import { parseArgs } from 'node:util';
import { startFixtureServer } from './fixtures/server.ts';
import type { Rect } from './browser/observers.ts';
import { injectScript, type Position } from './browser/inject.ts';
import { measureOnce, type Measurement } from './runs/measure.ts';
import { formatKb, renderTable } from './report/table.ts';

const options = {
  host: { type: 'string' },
  script: { type: 'string' },
  position: { type: 'string', default: 'head-async' },
} as const;

const POSITIONS: Position[] = ['head-sync', 'head-async', 'body-end'];

const { values, positionals } = parseArgs({ options, allowPositionals: true });

const action = positionals[0];

const usage: () => never = () => {
  console.error(
    'usage: (measure | serve) --host <name> [--script <url>] [--position head-sync|head-async|body-end]',
  );
  process.exit(1);
};

const isPosition = (p: string): p is Position => (POSITIONS as string[]).includes(p);

const host = values.host;
const { position, script } = values;
if (action !== 'measure' && action !== 'serve') usage();
if (!host) usage();
if (!isPosition(position)) usage();
if (script !== undefined && !URL.canParse(script)) usage();

// The subject script, or null for a baseline-only run.
const subject = script ? { src: script, position } : null;
const transformHtml = subject ? (html: string) => injectScript(html, subject) : undefined;

// Keeps the fixture up for external tools (Lighthouse) until Ctrl-C.
if (action === 'serve') {
  const server = await startFixtureServer(host, { transformHtml });
  const tag = subject ? ` with ${subject.src} at ${subject.position}` : '';
  console.log(`Serving fixtures/${host} at ${server.url}${tag} (Ctrl-C to stop)`);
  process.on('SIGINT', async () => {
    await server.stop();
    process.exit(0);
  });
  await new Promise(() => {});
}

const ms = (v: number | null) => (v === null ? '-' : `${Math.round(v)} ms`);
const rect = (r: Rect) => `${r.x},${r.y} ${r.width}x${r.height}`;

// Single-column report, same lines as 1.3 plus the network block.
const printOne = (m: Measurement) => {
  const { vitals, tasks, network } = m;
  console.log(`Fixture     ${m.host}`);
  console.log(`Title       ${m.title}`);
  console.log(`LCP         ${ms(vitals.lcp)}  ${vitals.lcpElement ?? ''}`);
  console.log(`CLS         ${vitals.cls.toFixed(3)}`);
  for (const shift of vitals.clsShifts) {
    console.log(`  ${Math.round(shift.startTime)} ms  ${shift.value.toFixed(3)}`);
    for (const src of shift.sources) {
      console.log(`    ${src.node}  ${rect(src.from)} -> ${rect(src.to)}`);
    }
  }
  console.log(`Long tasks  ${vitals.longTasks} (${Math.round(vitals.longTaskMs)} ms)`);
  console.log(`FCP         ${ms(m.fcp)}`);
  console.log(`TBT         ${ms(m.tbt)}`);
  console.log(
    `Tasks       ${tasks.count}, long ${tasks.long} (${Math.round(tasks.longMs)} ms)  [observer: ${vitals.longTasks} (${Math.round(vitals.longTaskMs)} ms)]`,
  );
  console.log(`Requests    ${network.totals.requests}`);
  console.log(`Bytes       ${formatKb(network.totals.bytes)}`);
  for (const o of network.origins) {
    console.log(
      `  ${o.origin.padEnd(28)}${String(o.requests).padStart(3)} req  ${formatKb(o.bytes)}`,
    );
  }
  console.log(`Trace       ${m.trace.events} events -> ${m.trace.file}`);
};

const baseline = await measureOnce({ host });

if (!subject) {
  printOne(baseline);
} else {
  const measured = await measureOnce({ host, subject });
  console.log(`Fixture     ${host}`);
  console.log(`Subject     ${subject.src}  (${subject.position})`);
  console.log();
  console.log(renderTable(baseline, measured));
  console.log();
  console.log(`Traces      ${baseline.trace.file}, ${measured.trace.file}`);
}
