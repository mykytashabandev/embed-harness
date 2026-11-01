import { parseArgs } from 'node:util';
import { startFixtureServer } from './fixtures/server.ts';
import { launchBrowser } from './browser/launch.ts';
import { installObservers, readVitals, type Rect } from './browser/observers.ts';
import { startTrace, stopTrace } from './trace/record.ts';
import { fcp, mainThreadTasks } from './trace/tasks.ts';
import { longTaskStats, totalBlockingTime } from './trace/metrics.ts';
import type { Browser } from 'puppeteer';

const SETTLE_MS = 1000;

const options = {
  host: { type: 'string' },
} as const;

const { values, positionals } = parseArgs({ options, allowPositionals: true });

const action = positionals[0];

if ((action !== 'measure' && action !== 'serve') || !values.host) {
  console.error('usage: measure --host <name> | serve --host <name>');
  process.exit(1);
}

// Keeps the fixture up for external tools (Lighthouse) until Ctrl-C.
if (action === 'serve') {
  const server = await startFixtureServer(values.host);
  console.log(`Serving fixtures/${values.host} at ${server.url} (Ctrl-C to stop)`);
  process.on('SIGINT', async () => {
    await server.stop();
    process.exit(0);
  });
  await new Promise(() => {});
}

let browser: Browser | undefined;
let server: Awaited<ReturnType<typeof startFixtureServer>> | undefined;

try {
  server = await startFixtureServer(values.host);
  browser = await launchBrowser();
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(installObservers);
  await startTrace(page, `out/trace-${values.host}.json`);

  await page.goto(server.url, { waitUntil: 'networkidle0', timeout: 15000 });
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

  const vitals = await readVitals(page);
  const events = await stopTrace(page);

  console.log(`Fixture     ${values.host}`);
  console.log(`Title       ${await page.title()}`);
  console.log(
    `LCP         ${vitals.lcp === null ? '-' : `${Math.round(vitals.lcp)} ms`}  ${vitals.lcpElement ?? ''}`,
  );
  console.log(`CLS         ${vitals.cls.toFixed(3)}`);
  const rect = (r: Rect) => `${r.x},${r.y} ${r.width}x${r.height}`;
  for (const shift of vitals.clsShifts) {
    console.log(`  ${Math.round(shift.startTime)} ms  ${shift.value.toFixed(3)}`);
    for (const src of shift.sources) {
      console.log(`    ${src.node}  ${rect(src.from)} -> ${rect(src.to)}`);
    }
  }
  console.log(`Long tasks  ${vitals.longTasks} (${Math.round(vitals.longTaskMs)} ms)`);

  const tasks = mainThreadTasks(events);
  const paint = fcp(events);
  const windowEnd = tasks.at(-1)?.end ?? 0;
  const tbt = paint === null ? null : totalBlockingTime(tasks, paint, windowEnd);
  const long = longTaskStats(tasks);
  console.log(`FCP         ${paint === null ? '-' : `${Math.round(paint)} ms`}`);
  console.log(`TBT         ${tbt === null ? '-' : `${Math.round(tbt)} ms`}`);
  console.log(
    `Tasks       ${tasks.length}, long ${long.count} (${Math.round(long.totalMs)} ms)  [observer: ${vitals.longTasks} (${Math.round(vitals.longTaskMs)} ms)]`,
  );
  console.log(`Trace       ${events.length} events -> out/trace-${values.host}.json`);
} finally {
  await browser?.close();
  await server?.stop();
}
