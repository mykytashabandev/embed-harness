import { describe, expect, test } from 'bun:test';
import type { Protocol } from 'puppeteer';
import { createRecorder, perOrigin, totals, type NetworkEvent } from './requests.ts';

const A = 'http://localhost:4100';
const B = 'https://js.stripe.com';

// Only the fields the recorder reads; the CDP types carry many more.
const sent = (
  id: string,
  url: string,
  opts: { ts?: number; type?: string; redirect?: { status: number; bytes: number } } = {},
): NetworkEvent => ({
  method: 'Network.requestWillBeSent',
  params: {
    requestId: id,
    request: { url, method: 'GET' },
    type: opts.type ?? 'Script',
    initiator: { type: 'parser', url: `${A}/` },
    timestamp: opts.ts ?? 10,
    ...(opts.redirect && {
      redirectResponse: {
        status: opts.redirect.status,
        encodedDataLength: opts.redirect.bytes,
      },
    }),
  } as Protocol.Network.RequestWillBeSentEvent,
});

const received = (id: string, status = 200, mimeType = 'text/javascript'): NetworkEvent => ({
  method: 'Network.responseReceived',
  params: {
    requestId: id,
    response: { status, mimeType, encodedDataLength: 300 },
  } as Protocol.Network.ResponseReceivedEvent,
});

const finished = (id: string, bytes: number, ts = 11): NetworkEvent => ({
  method: 'Network.loadingFinished',
  params: { requestId: id, timestamp: ts, encodedDataLength: bytes },
});

const failed = (id: string, ts = 11): NetworkEvent => ({
  method: 'Network.loadingFailed',
  params: {
    requestId: id,
    timestamp: ts,
    type: 'Script',
    errorText: 'net::ERR_FAILED',
  } as Protocol.Network.LoadingFailedEvent,
});

const record = (events: NetworkEvent[]) => {
  const recorder = createRecorder();
  for (const e of events) recorder.handle(e);
  return recorder.requests();
};

describe('createRecorder', () => {
  test('one finished request: fields from all three events, times relative to the first request', () => {
    const [req, ...rest] = record([
      sent('1', `${A}/`, { ts: 10, type: 'Document' }),
      sent('2', `${A}/app.js`, { ts: 10.1 }),
      received('2', 200, 'text/javascript'),
      finished('2', 5000, 10.25),
    ]).filter((r) => r.url.endsWith('app.js'));
    expect(rest).toHaveLength(0);
    expect(req).toMatchObject({
      url: `${A}/app.js`,
      origin: A,
      type: 'Script',
      initiator: 'parser',
      initiatorUrl: `${A}/`,
      status: 200,
      mimeType: 'text/javascript',
      bytes: 5000,
      failed: false,
    });
    expect(req!.start).toBeCloseTo(100);
    expect(req!.end).toBeCloseTo(250);
  });

  test('bytes come from loadingFinished, not responseReceived', () => {
    const [req] = record([sent('1', `${A}/`), received('1'), finished('1', 9000)]);
    expect(req!.bytes).toBe(9000);
  });

  test('redirect hop is its own request with its own status and bytes', () => {
    const reqs = record([
      sent('1', `${A}/old`, { ts: 10 }),
      sent('1', `${A}/new`, { ts: 10.05, redirect: { status: 302, bytes: 200 } }),
      received('1'),
      finished('1', 4000, 10.2),
    ]);
    expect(reqs).toHaveLength(2);
    const hop = reqs.find((r) => r.url.endsWith('/old'))!;
    const final = reqs.find((r) => r.url.endsWith('/new'))!;
    expect(hop).toMatchObject({ status: 302, bytes: 200 });
    expect(hop.end).toBeCloseTo(50);
    expect(final).toMatchObject({ status: 200, bytes: 4000 });
    expect(final.start).toBeCloseTo(50);
  });

  test('failed request is counted with 0 bytes', () => {
    const [req] = record([sent('1', `${B}/v3/`), failed('1')]);
    expect(req).toMatchObject({ failed: true, bytes: 0 });
    expect(req!.end).not.toBeNull();
  });

  test('unfinished request is counted with end null and 0 bytes', () => {
    const [req] = record([sent('1', `${B}/v3/`), received('1')]);
    expect(req).toMatchObject({ end: null, bytes: 0, status: 200 });
  });

  test('each request appears once after it finishes', () => {
    expect(record([sent('1', `${A}/`), finished('1', 100)])).toHaveLength(1);
  });

  test('data: URL is skipped', () => {
    const reqs = record([
      sent('1', 'data:image/png;base64,AAAA'),
      finished('1', 0),
      sent('2', `${A}/`),
      finished('2', 100),
    ]);
    expect(reqs.map((r) => r.url)).toEqual([`${A}/`]);
  });

  test('events for an unknown requestId are ignored', () => {
    expect(record([received('x'), finished('x', 100), failed('x')])).toHaveLength(0);
  });
});

describe('perOrigin / totals', () => {
  const reqs = record([
    sent('1', `${A}/`),
    finished('1', 1000),
    sent('2', `${A}/app.js`),
    finished('2', 2000),
    sent('3', `${B}/v3/`),
    finished('3', 50_000),
    sent('4', `${B}/fail.js`),
    failed('4'),
  ]);

  test('two origins summed and ordered by bytes descending', () => {
    expect(perOrigin(reqs)).toEqual([
      { origin: B, requests: 2, bytes: 50_000 },
      { origin: A, requests: 2, bytes: 3000 },
    ]);
  });

  test('totals equals the sum of perOrigin', () => {
    const origins = perOrigin(reqs);
    expect(totals(reqs)).toEqual({
      requests: origins.reduce((n, o) => n + o.requests, 0),
      bytes: origins.reduce((n, o) => n + o.bytes, 0),
    });
    expect(totals(reqs)).toEqual({ requests: 4, bytes: 53_000 });
  });

  test('empty input', () => {
    expect(perOrigin([])).toEqual([]);
    expect(totals([])).toEqual({ requests: 0, bytes: 0 });
  });
});
