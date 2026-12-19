import { startFixtureServer } from '../fixtures/server.ts';
import { launchBrowser } from '../browser/launch.ts';
import { installObservers, readVitals, type Vitals } from '../browser/observers.ts';
import { injectScript, type Position } from '../browser/inject.ts';
import { startTrace, stopTrace } from '../trace/record.ts';
import { fcp, mainThreadTasks } from '../trace/tasks.ts';
import { longTaskStats, totalBlockingTime } from '../trace/metrics.ts';
import {
  attachRecorder,
  createRecorder,
  perOrigin,
  totals,
  type NetworkRequest,
  type OriginStat,
} from '../network/requests.ts';

const SETTLE_MS = 1000;
const GOTO_TIMEOUT_MS = 15000;

export interface Subject {
  src: string; // the main script URL; for a preset, the one its snippet loads
  position: Position;
  name?: string; // preset name from src/subjects.ts
  html?: string; // preset install snippet, injected verbatim instead of <script src>
}

// One page load. JSON-serialisable: 1.6 commits these.
export interface Measurement {
  host: string;
  cpu: number; // CPU slowdown factor applied via CDP; 1 = none
  subject: Subject | null;
  title: string;
  vitals: Vitals;
  fcp: number | null;
  tbt: number | null;
  tasks: { count: number; long: number; longMs: number };
  network: {
    requests: NetworkRequest[];
    totals: { requests: number; bytes: number };
    origins: OriginStat[];
  };
  trace: { events: number; file: string };
}

// Fresh server, browser, profile, trace and recorder per load, so runs never share state.
export const measureOnce = async (opts: {
  host: string;
  subject?: Subject | null;
  cpu?: number;
}): Promise<Measurement> => {
  const subject = opts.subject ?? null;
  const cpu = opts.cpu ?? 1;
  const traceFile = `out/trace-${opts.host}-${subject ? 'subject' : 'baseline'}.json`;
  const transformHtml = subject ? (html: string) => injectScript(html, subject) : undefined;

  const server = await startFixtureServer(opts.host, { transformHtml });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    // Lighthouse's mobile preset slows the CPU 4x; without it a fast laptop hides main-thread cost.
    if (cpu > 1) {
      const cdp = await page.createCDPSession();
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    }
    await page.evaluateOnNewDocument(installObservers);
    const recorder = createRecorder();
    await attachRecorder(page, recorder);
    await startTrace(page, traceFile);

    await page.goto(server.url, { waitUntil: 'networkidle0', timeout: GOTO_TIMEOUT_MS });
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    const title = await page.title();
    const vitals = await readVitals(page);
    const events = await stopTrace(page);
    const requests = recorder.requests();

    const tasks = mainThreadTasks(events);
    const paint = fcp(events);
    const windowEnd = tasks.at(-1)?.end ?? 0;
    const long = longTaskStats(tasks);

    return {
      host: opts.host,
      cpu,
      subject,
      title,
      vitals,
      fcp: paint,
      tbt: paint === null ? null : totalBlockingTime(tasks, paint, windowEnd),
      tasks: { count: tasks.length, long: long.count, longMs: long.totalMs },
      network: { requests, totals: totals(requests), origins: perOrigin(requests) },
      trace: { events: events.length, file: traceFile },
    };
  } finally {
    await browser.close();
    await server.stop();
  }
};
