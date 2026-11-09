import type { Measurement } from '../runs/measure.ts';

// Decimal kB with one decimal, the DevTools convention (not KiB).
export const formatKb = (bytes: number): string => `${(bytes / 1000).toFixed(1)} kB`;

const ms = (v: number | null) => (v === null ? '-' : `${Math.round(v)} ms`);

// Delta always carries a sign so a zero reads as "+0", not as a missing value.
const signed = (v: number, format: (n: number) => string) =>
  `${v < 0 ? '-' : '+'}${format(Math.abs(v))}`;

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
