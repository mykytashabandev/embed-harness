import type { Measurement } from '../runs/measure.ts';
import type { Comparison, Metric, MetricRow, OriginRow, Summary } from '../runs/repeat.ts';

// Decimal kB with one decimal, the DevTools convention (not KiB).
export const formatKb = (bytes: number): string => `${(bytes / 1000).toFixed(1)} kB`;

const ms = (v: number | null) => (v === null ? '-' : `${Math.round(v)} ms`);

// Delta always carries a sign so a zero reads as "+0", not as a missing value.
// A value that rounds to zero is "+0", never "-0".
const signed = (v: number, format: (n: number) => string) => {
  const body = format(Math.abs(v));
  return `${v < 0 && /[1-9]/.test(body) ? '-' : '+'}${body}`;
};

const deltaMs = (a: number | null, b: number | null) =>
  a === null || b === null ? '-' : signed(b - a, (n) => `${Math.round(n)} ms`);

interface Row {
  metric: string;
  baseline: string;
  subject: string;
  delta: string;
}

const metricRows = (b: Measurement, s: Measurement): Row[] => [
  {
    metric: 'LCP',
    baseline: ms(b.vitals.lcp),
    subject: ms(s.vitals.lcp),
    delta: deltaMs(b.vitals.lcp, s.vitals.lcp),
  },
  {
    metric: 'CLS',
    baseline: b.vitals.cls.toFixed(3),
    subject: s.vitals.cls.toFixed(3),
    delta: signed(s.vitals.cls - b.vitals.cls, (n) => n.toFixed(3)),
  },
  { metric: 'FCP', baseline: ms(b.fcp), subject: ms(s.fcp), delta: deltaMs(b.fcp, s.fcp) },
  { metric: 'TBT', baseline: ms(b.tbt), subject: ms(s.tbt), delta: deltaMs(b.tbt, s.tbt) },
  {
    metric: 'Long tasks',
    baseline: String(b.tasks.long),
    subject: String(s.tasks.long),
    delta: signed(s.tasks.long - b.tasks.long, String),
  },
  {
    metric: 'Requests',
    baseline: String(b.network.totals.requests),
    subject: String(s.network.totals.requests),
    delta: signed(s.network.totals.requests - b.network.totals.requests, String),
  },
  {
    metric: 'Bytes',
    baseline: formatKb(b.network.totals.bytes),
    subject: formatKb(s.network.totals.bytes),
    delta: signed(s.network.totals.bytes - b.network.totals.bytes, formatKb),
  },
];

// One row per origin seen in either run, subject bytes descending, '-' where absent.
const originRows = (b: Measurement, s: Measurement): Row[] => {
  const cell = (m: Measurement, origin: string) => {
    const stat = m.network.origins.find((o) => o.origin === origin);
    return stat ? `${String(stat.requests).padStart(3)} req  ${formatKb(stat.bytes)}` : '-';
  };
  const origins = [...s.network.origins.map((o) => o.origin)];
  for (const o of b.network.origins) if (!origins.includes(o.origin)) origins.push(o.origin);
  return origins.map((origin) => ({
    metric: origin,
    baseline: cell(b, origin),
    subject: cell(s, origin),
    delta: '',
  }));
};

// Pads each column to its widest cell; the header is a row like any other.
const layout = (header: Row, rows: Row[]): string => {
  const all = [header, ...rows];
  const keys = ['metric', 'baseline', 'subject', 'delta'] as const;
  const width = Object.fromEntries(
    keys.map((k) => [k, Math.max(...all.map((r) => r[k].length))]),
  ) as Record<(typeof keys)[number], number>;
  return all
    .map((r) =>
      keys
        .map((k) => r[k].padEnd(width[k]))
        .join('   ')
        .trimEnd(),
    )
    .join('\n');
};

export const renderTable = (baseline: Measurement, subject: Measurement): string => {
  const metrics = layout(
    { metric: 'Metric', baseline: 'Baseline', subject: 'Subject', delta: 'Delta' },
    metricRows(baseline, subject),
  );
  const origins = layout(
    { metric: 'Origin', baseline: 'Baseline', subject: 'Subject', delta: '' },
    originRows(baseline, subject),
  );
  return `${metrics}\n\n${origins}`;
};

// One formatter per metric, shared by cells, deltas and noise.
const FORMAT: Record<Metric, (n: number) => string> = {
  LCP: (n) => `${Math.round(n)} ms`,
  CLS: (n) => n.toFixed(3),
  FCP: (n) => `${Math.round(n)} ms`,
  TBT: (n) => `${Math.round(n)} ms`,
  'Long tasks': (n) => String(Math.round(n * 10) / 10),
  Requests: (n) => String(Math.round(n * 10) / 10),
  Bytes: formatKb,
};

const valid = (n: number) => !Number.isNaN(n);

const summaryCell = (s: Summary, format: (n: number) => string, runs: number) => {
  if (!valid(s.median)) return '-';
  return runs > 1 ? `${format(s.median)} (p75 ${format(s.p75)})` : format(s.median);
};

const comparisonRow = (r: MetricRow, runs: number): Row & { noise: string } => {
  const format = FORMAT[r.metric];
  const known = valid(r.delta);
  const marker = runs > 1 && known && r.withinNoise ? '~ ' : '  ';
  return {
    metric: r.metric,
    baseline: summaryCell(r.baseline, format, runs),
    subject: summaryCell(r.subject, format, runs),
    delta: known ? `${marker}${signed(r.delta, format)}` : '-',
    noise: runs > 1 && valid(r.noise) ? `±${format(r.noise)}` : '-',
  };
};

const originCell = (stat: OriginRow['baseline']) =>
  stat
    ? `${String(Math.round(stat.requests * 10) / 10).padStart(3)} req  ${formatKb(stat.bytes)}`
    : '-';

// Same padding rule as `layout`, any number of columns.
const columns = (rows: string[][]): string => {
  const width = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows
    .map((r) =>
      r
        .map((c, i) => c.padEnd(width[i]!))
        .join('   ')
        .trimEnd(),
    )
    .join('\n');
};

// Median (p75) per side, delta of medians, noise = the larger interquartile range.
export const renderComparison = (c: Comparison): string => {
  const rows = c.metrics.map((r) => comparisonRow(r, c.runs));
  const metrics = columns([
    ['Metric', 'Baseline', 'Subject', 'Delta', 'Noise'],
    ...rows.map((r) => [r.metric, r.baseline, r.subject, r.delta, r.noise]),
  ]);

  const notes =
    c.runs > 1
      ? c.metrics
          .filter((r) => valid(r.delta) && r.withinNoise)
          .map(
            (r) =>
              `~ ${r.metric} delta ${signed(r.delta, FORMAT[r.metric])} is within run-to-run spread (±${FORMAT[r.metric](r.noise)})`,
          )
      : ['Noise: n/a (1 run)'];

  const origins = columns([
    ['Origin', 'Baseline', 'Subject'],
    ...c.origins.map((o) => [o.origin, originCell(o.baseline), originCell(o.subject)]),
  ]);

  const parts = [metrics, notes.join('\n'), origins].filter((p) => p.length > 0);
  return parts.join('\n\n');
};
