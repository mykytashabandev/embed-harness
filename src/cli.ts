import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { startFixtureServer } from './fixtures/server.ts';
import type { Rect } from './browser/observers.ts';
import { injectScript, type Position } from './browser/inject.ts';
import { measureOnce, type Measurement, type Subject } from './runs/measure.ts';
import { SUBJECTS, isSubjectName } from './subjects.ts';
import { compare, repeat } from './runs/repeat.ts';
import { formatKb, renderComparison } from './report/table.ts';

const options = {
  host: { type: 'string' },
  script: { type: 'string' },
  subject: { type: 'string' },
  position: { type: 'string' },
  runs: { type: 'string', default: '1' },
  cpu: { type: 'string', default: '1' },
} as const;

const POSITIONS: Position[] = ['head-sync', 'head-async', 'body-end'];

const { values, positionals } = parseArgs({ options, allowPositionals: true });

const action = positionals[0];

const usage: () => never = () => {
  console.error(
    `usage: (measure | serve) --host <name> [--script <url> | --subject ${Object.keys(SUBJECTS).join('|')}] [--position head-sync|head-async|body-end] [--runs <n>] [--cpu <slowdown>]`,
  );
  process.exit(1);
};

const isPosition = (p: string): p is Position => (POSITIONS as string[]).includes(p);

const host = values.host;
const { script, subject: preset } = values;
if (action !== 'measure' && action !== 'serve') usage();
if (!host) usage();
if (script !== undefined && preset !== undefined) usage();
if (script !== undefined && !URL.canParse(script)) usage();
if (preset !== undefined && !isSubjectName(preset)) usage();
// A preset brings the position its vendor documents; --position overrides it.
const position =
  values.position ??
  (preset !== undefined && isSubjectName(preset) ? SUBJECTS[preset].position : 'head-async');
if (!isPosition(position)) usage();
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) usage();
const cpu = Number(values.cpu);
if (!Number.isFinite(cpu) || cpu < 1) usage();

// The subject: a preset snippet, a bare script URL, or null for a baseline-only run.
const subject: Subject | null =
  preset !== undefined && isSubjectName(preset)
    ? { ...SUBJECTS[preset], name: preset, position }
    : script
      ? { src: script, position }
      : null;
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

// Without a subject: one load, no warm-up. A smoke test, not a comparison.
if (!subject) {
  printOne(await measureOnce({ host, cpu }));
  process.exit(0);
}

// Every subject run goes through `repeat`, even --runs 1, so the warm-up absorbs the cold launch.
const total = runs;
const series = await repeat({
  host,
  subject,
  runs,
  cpu,
  onLoad: (label, index, m) => {
    console.error(
      `[${index}/${total}] ${label.padEnd(9)} LCP ${ms(m.vitals.lcp)}  TBT ${ms(m.tbt)}  ${formatKb(m.network.totals.bytes)}`,
    );
  },
});
const comparison = compare(series);

const outFile = `out/runs-${host}-${subject.name ?? 'script'}-${subject.position}${cpu > 1 ? `-cpu${cpu}` : ''}.json`;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync(
  outFile,
  JSON.stringify(
    { host, subject, runs, cpu, date: new Date().toISOString(), series, comparison },
    null,
    2,
  ),
);

console.log(`Fixture     ${host}`);
console.log(
  `Subject     ${subject.name ? `${subject.name}: ` : ''}${subject.src}  (${subject.position})`,
);
console.log(
  `Runs        ${runs} pairs, alternating, after 1 warm-up load${cpu > 1 ? `, CPU ${cpu}x slower` : ''}`,
);
console.log();
console.log(renderComparison(comparison));
console.log();
console.log(`Results     ${outFile}`);
console.log(
  `Traces      last load only: ${series.baseline.at(-1)!.trace.file}, ${series.subject.at(-1)!.trace.file}`,
);
