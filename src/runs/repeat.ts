import { measureOnce, type Measurement, type Subject } from './measure.ts';

export interface Series {
  baseline: Measurement[];
  subject: Measurement[];
}

export interface Summary {
  median: number;
  p25: number;
  p75: number;
  min: number;
  max: number;
  spread: number; // p75 - p25, the interquartile range
}

// Row order of the comparison; same labels as the 1.4 table.
export const METRICS = ['LCP', 'CLS', 'FCP', 'TBT', 'Long tasks', 'Requests', 'Bytes'] as const;
export type Metric = (typeof METRICS)[number];

export interface MetricRow {
  metric: Metric;
  baseline: Summary;
  subject: Summary;
  delta: number; // median(subject) - median(baseline)
  noise: number; // max(spread(baseline), spread(subject))
  withinNoise: boolean; // |delta| <= noise
}

export interface OriginRow {
  origin: string;
  baseline: { requests: number; bytes: number } | null; // medians across runs; null when never seen
  subject: { requests: number; bytes: number } | null;
}

export interface Comparison {
  metrics: MetricRow[];
  origins: OriginRow[];
  runs: number;
}

// `index` is the pair number, 1-based; the discarded warm-up load is index 0.
export type LoadLabel = 'warmup' | 'baseline' | 'subject';

const sorted = (values: number[]): number[] => {
  if (values.length === 0) throw new Error('no values');
  return [...values].sort((a, b) => a - b);
};

// Middle value for odd n, mean of the two middle values for even n.
export const median = (values: number[]): number => {
  const s = sorted(values);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

// Nearest-rank: sort ascending, take the value at index ceil(p / 100 * n) - 1.
export const percentile = (values: number[], p: number): number => {
  const s = sorted(values);
  const index = Math.max(0, Math.ceil((p / 100) * s.length) - 1);
  return s[Math.min(index, s.length - 1)]!;
};

export const summarize = (values: number[]): Summary => {
  const s = sorted(values);
  const p25 = percentile(s, 25);
  const p75 = percentile(s, 75);
  return { median: median(s), p25, p75, min: s[0]!, max: s.at(-1)!, spread: p75 - p25 };
};

// How each metric is read from one load. null (no FCP, no LCP) is skipped, not counted as 0.
const READ: Record<Metric, (m: Measurement) => number | null> = {
  LCP: (m) => m.vitals.lcp,
  CLS: (m) => m.vitals.cls,
  FCP: (m) => m.fcp,
  TBT: (m) => m.tbt,
  'Long tasks': (m) => m.tasks.long,
  Requests: (m) => m.network.totals.requests,
  Bytes: (m) => m.network.totals.bytes,
};

const EMPTY: Summary = { median: NaN, p25: NaN, p75: NaN, min: NaN, max: NaN, spread: NaN };

const summarizeMetric = (loads: Measurement[], metric: Metric): Summary => {
  const values = loads.map(READ[metric]).filter((v): v is number => v !== null);
  return values.length === 0 ? EMPTY : summarize(values);
};

// Median requests and bytes per origin. A run where the origin is absent counts as 0, so an
// origin that shows up in 2 of 7 runs reads as its typical cost, not its cost when present.
const originMedian = (loads: Measurement[], origin: string) => {
  const stats = loads.map((m) => m.network.origins.find((o) => o.origin === origin));
  if (stats.every((s) => s === undefined)) return null;
  return {
    requests: median(stats.map((s) => s?.requests ?? 0)),
    bytes: median(stats.map((s) => s?.bytes ?? 0)),
  };
};

export const compare = (series: Series): Comparison => {
  const metrics = METRICS.map((metric): MetricRow => {
    const baseline = summarizeMetric(series.baseline, metric);
    const subject = summarizeMetric(series.subject, metric);
    const delta = subject.median - baseline.median;
    const noise = Math.max(baseline.spread, subject.spread);
    // Float noise from CLS sums must not turn 0.1 - 0.1 into "outside noise".
    const withinNoise = Math.abs(delta) <= noise + 1e-9;
    return { metric, baseline, subject, delta, noise, withinNoise };
  });

  const names = new Set<string>();
  for (const m of [...series.subject, ...series.baseline]) {
    for (const o of m.network.origins) names.add(o.origin);
  }
  const origins = [...names]
    .map((origin) => ({
      origin,
      baseline: originMedian(series.baseline, origin),
      subject: originMedian(series.subject, origin),
    }))
    .sort((a, b) => (b.subject?.bytes ?? 0) - (a.subject?.bytes ?? 0));

  return { metrics, origins, runs: Math.min(series.baseline.length, series.subject.length) };
};

// One warm-up baseline (discarded), then `runs` pairs in alternating order: baseline, subject.
// Drift (thermal, CDN, background load) then hits both sides equally, and the cold first
// launch of the process lands on the warm-up instead of the first baseline.
export const repeat = async (opts: {
  host: string;
  subject: Subject;
  runs: number;
  cpu?: number;
  onLoad?: (label: LoadLabel, index: number, m: Measurement) => void;
}): Promise<Series> => {
  const { host, subject, runs, cpu, onLoad } = opts;
  const series: Series = { baseline: [], subject: [] };

  const warmup = await measureOnce({ host, cpu });
  onLoad?.('warmup', 0, warmup);

  for (let i = 1; i <= runs; i++) {
    const b = await measureOnce({ host, cpu });
    series.baseline.push(b);
    onLoad?.('baseline', i, b);

    const s = await measureOnce({ host, subject, cpu });
    series.subject.push(s);
    onLoad?.('subject', i, s);
  }
  return series;
};
