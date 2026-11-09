// Event order seen with out/explore-network.ts (quest 1.4 step 3), one request:
//
// Network.requestWillBeSent  { requestId, request: { url, method }, type, initiator: { type, url? },
//                              timestamp (monotonic seconds), redirectResponse? }
//                            Document requestId is a 32-hex loader id, subresources are "<pid>.<n>".
//                            On a redirect the same requestId is sent again with redirectResponse
//                            = the 30x response of the previous hop.
// Network.responseReceived   { requestId, type, response: { status, mimeType, encodedDataLength } }
//                            response.encodedDataLength is bytes so far (headers). Do not use.
// Network.loadingFinished    { requestId, timestamp, encodedDataLength }   <- the wire bytes
// Network.loadingFailed      { requestId, timestamp, errorText, canceled }
//
// All 20 shop requests: requestWillBeSent for everything first (preload scanner), then
// responseReceived + loadingFinished pairs in completion order, not request order.

import type { CDPSession, Page, Protocol } from 'puppeteer';

export interface NetworkRequest {
  url: string;
  origin: string;
  type: string; // Protocol.Network.ResourceType: Document, Stylesheet, Image, Font, Script, Fetch, XHR, Ping...
  initiator: string; // initiator.type: parser, script, preload, other
  initiatorUrl: string | null;
  status: number | null; // null until responseReceived (or never, when failed before headers)
  mimeType: string | null;
  bytes: number; // encodedDataLength from loadingFinished (or redirectResponse for a hop); 0 if failed/unfinished
  failed: boolean;
  start: number; // ms relative to the first request seen
  end: number | null; // null when never finished
}

export interface OriginStat {
  origin: string;
  requests: number;
  bytes: number;
}

// The four events the recorder handles. `handle` is a reducer so tests feed it without a browser.
export type NetworkEvent =
  | { method: 'Network.requestWillBeSent'; params: Protocol.Network.RequestWillBeSentEvent }
  | { method: 'Network.responseReceived'; params: Protocol.Network.ResponseReceivedEvent }
  | { method: 'Network.loadingFinished'; params: Protocol.Network.LoadingFinishedEvent }
  | { method: 'Network.loadingFailed'; params: Protocol.Network.LoadingFailedEvent };

export interface Recorder {
  handle(event: NetworkEvent): void;
  requests(): NetworkRequest[];
}

export const createRecorder = (): Recorder => {
  const open = new Map<string, NetworkRequest>(); // in flight, by requestId
  const done: NetworkRequest[] = [];

  // CDP timestamps are monotonic seconds; report ms relative to the first request seen.
  let t0: number | null = null;
  const relative = (timestamp: number): number => {
    t0 ??= timestamp;
    return (timestamp - t0) * 1000;
  };

  const close = (id: string, req: NetworkRequest, timestamp: number) => {
    req.end = relative(timestamp);
    open.delete(id);
    done.push(req);
  };

  const handle: Recorder['handle'] = (event) => {
    switch (event.method) {
      case 'Network.requestWillBeSent': {
        const { requestId, request, redirectResponse, initiator, timestamp } = event.params;

        // Same requestId sent again: the previous hop ended with a 30x; count it on its own.
        const hop = redirectResponse && open.get(requestId);
        if (hop && redirectResponse) {
          hop.status = redirectResponse.status;
          hop.bytes = redirectResponse.encodedDataLength;
          close(requestId, hop, timestamp);
        }

        const { protocol } = new URL(request.url);
        if (protocol !== 'http:' && protocol !== 'https:') break;

        open.set(requestId, {
          url: request.url,
          origin: new URL(request.url).origin,
          type: event.params.type || 'Other',
          initiator: initiator.type,
          initiatorUrl: initiator.url || null,
          status: null,
          mimeType: null,
          bytes: 0,
          failed: false,
          start: relative(timestamp),
          end: null,
        });
        break;
      }
      case 'Network.responseReceived': {
        const req = open.get(event.params.requestId);
        if (!req) break;
        req.status = event.params.response.status;
        req.mimeType = event.params.response.mimeType;
        break;
      }
      case 'Network.loadingFinished': {
        const req = open.get(event.params.requestId);
        if (!req) break;
        req.bytes = event.params.encodedDataLength;
        close(event.params.requestId, req, event.params.timestamp);
        break;
      }
      case 'Network.loadingFailed': {
        const req = open.get(event.params.requestId);
        if (!req) break;
        req.failed = true;
        close(event.params.requestId, req, event.params.timestamp);
        break;
      }
    }
  };

  // Finished first, then whatever is still in flight (end null, bytes 0).
  const requests = () => [...done, ...open.values()];

  return { handle, requests };
};

// Bytes descending.
export const perOrigin = (requests: NetworkRequest[]): OriginStat[] => {
  const originMap = new Map<string, OriginStat>();

  for (const req of requests) {
    const stat = originMap.get(req.origin) ?? { origin: req.origin, requests: 0, bytes: 0 };
    originMap.set(req.origin, stat);
    stat.requests += 1;
    stat.bytes += req.bytes;
  }

  return [...originMap.values()].sort((a, b) => b.bytes - a.bytes);
};

export const totals = (requests: NetworkRequest[]): { requests: number; bytes: number } => ({
  requests: requests.length,
  bytes: requests.reduce((sum, req) => sum + req.bytes, 0),
});

// Page session plus one per child target (cross-origin iframes, workers). Call before page.goto.
//
// Child targets run in their own renderer; the page session never sees their requests. Instead of
// waiting for Puppeteer's `targetcreated` (by then the target may have fetched already), ask Chrome
// to pause every new target at start, enable Network on it, then let it run. Chrome holds a target
// until each session that asked for the pause resumes it, so Puppeteer's own attach cannot race us.
export const attachRecorder = async (page: Page, recorder: Recorder): Promise<void> => {
  const listen = async (session: CDPSession) => {
    session.on('Network.requestWillBeSent', (params) =>
      recorder.handle({ method: 'Network.requestWillBeSent', params }),
    );
    session.on('Network.responseReceived', (params) =>
      recorder.handle({ method: 'Network.responseReceived', params }),
    );
    session.on('Network.loadingFinished', (params) =>
      recorder.handle({ method: 'Network.loadingFinished', params }),
    );
    session.on('Network.loadingFailed', (params) =>
      recorder.handle({ method: 'Network.loadingFailed', params }),
    );
    await session.send('Network.enable');
  };

  // Attach to children of `session`, recursively: an iframe inside an iframe is a child of a child.
  const autoAttach = async (session: CDPSession) => {
    session.on('Target.attachedToTarget', async ({ sessionId, waitingForDebugger }) => {
      const child = session.connection()?.session(sessionId);
      if (!child) return;
      try {
        await listen(child);
        await autoAttach(child);
      } catch {
        // Target closed before setup finished; whatever it fetched is lost either way.
      } finally {
        if (waitingForDebugger) await child.send('Runtime.runIfWaitingForDebugger').catch(() => {});
      }
    });
    await session.send('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
    });
  };

  const session = await page.createCDPSession();
  await listen(session);
  await autoAttach(session);
};
