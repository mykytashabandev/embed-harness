import { describe, expect, test } from 'bun:test';
import type { OriginStat } from '../network/requests.ts';
import type { Measurement } from './measure.ts';
import { compare, median, percentile, summarize, type Metric, type Series } from './repeat.ts';

const LOCAL = 'http://localhost:4100';
const STRIPE = 'https://js.stripe.com';

const SHOP: OriginStat = { origin: LOCAL, requests: 20, bytes: 912_300 };

// Only what compare reads: the metrics, totals and origins. The request list stays empty.
const load = (
  o: {
    lcp?: number;
    cls?: number;
    fcp?: number;
    tbt?: number;
    long?: number;
    origins?: OriginStat[];
  } = {},
): Measurement => {
  const origins = o.origins ?? [SHOP];
  return {
    host: 'shop',
    cpu: 1,
    subject: null,
    title: 'Shop',
    vitals: {
      lcp: o.lcp ?? 76,
      lcpElement: 'img[src=/img/hero.jpg]',
      cls: o.cls ?? 0,
      clsShifts: [],
      longTasks: o.long ?? 0,
      longTaskMs: 0,
    },
    fcp: o.fcp ?? 40,
    tbt: o.tbt ?? 0,
    tasks: { count: 200, long: o.long ?? 0, longMs: 0 },
    network: {
      requests: [],
      totals: {
        requests: origins.reduce((n, s) => n + s.requests, 0),
        bytes: origins.reduce((n, s) => n + s.bytes, 0),
      },
      origins,
    },
    trace: { events: 17_000, file: 'out/trace-shop-baseline.json' },
  };
};

const row = (series: Series, metric: Metric) =>
  compare(series).metrics.find((r) => r.metric === metric)!;

describe('median', () => {
  test('odd n: the middle value of the sorted list', () => {
    expect(median([76, 80, 72, 108, 76, 74, 78])).toBe(76);
  });

  test('even n: the mean of the two middle values', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  test('single value', () => {
    expect(median([42])).toBe(42);
  });

  test('does not reorder the input', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe('percentile', () => {
  const seven = [76, 80, 72, 108, 76, 74, 78]; // sorted: 72 74 76 76 78 80 108

  test('p75 of 7 is the 6th sorted value', () => {
    expect(percentile(seven, 75)).toBe(80);
  });

  test('p25 of 7 is the 2nd sorted value', () => {
    expect(percentile(seven, 25)).toBe(74);
  });

  test('p75 of 1 is the value', () => {
    expect(percentile([42], 75)).toBe(42);
  });

  test('p100 is the max', () => {
    expect(percentile(seven, 100)).toBe(108);
  });

  test('is a value that happened, never an interpolation', () => {
    expect(percentile([10, 20, 30, 40], 75)).toBe(30);
  });

  test('does not reorder the input', () => {
    const values = [3, 1, 2];
    percentile(values, 75);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe('summarize', () => {
  test('seven runs with one outlier', () => {
    expect(summarize([76, 80, 72, 108, 76, 74, 78])).toEqual({
      median: 76,
      p25: 74,
      p75: 80,
      min: 72,
      max: 108,
      spread: 6,
    });
  });

  test('one run: every field is the value and spread is 0', () => {
    expect(summarize([42])).toEqual({ median: 42, p25: 42, p75: 42, min: 42, max: 42, spread: 0 });
  });
});

describe('compare', () => {
  // Seven pairs. LCP moves less than it jitters, FCP moves far more, Stripe's bundle changes size
  // between runs.
  const baselineLcp = [76, 80, 72, 108, 76, 74, 78]; // median 76, spread 6
  const subjectLcp = [70, 82, 68, 74, 66, 72, 90]; // median 72, spread 14
  const baselineFcp = [40, 42, 41, 40, 43, 41, 42]; // median 41, spread 2
  const subjectFcp = [280, 284, 282, 281, 286, 283, 282]; // median 282, spread 3
  const stripeBytes = [288_000, 270_000, 288_100, 287_900, 288_000, 270_100, 288_050]; // median 288 000, spread 17 950

  const series: Series = {
    baseline: baselineLcp.map((lcp, i) => load({ lcp, fcp: baselineFcp[i] })),
    subject: subjectLcp.map((lcp, i) =>
      load({
        lcp,
        fcp: subjectFcp[i],
        origins: [SHOP, { origin: STRIPE, requests: 1, bytes: stripeBytes[i]! }],
      }),
    ),
  };

  test('metrics in table order, runs is the number of pairs', () => {
    const c = compare(series);
    expect(c.metrics.map((r) => r.metric)).toEqual([
      'LCP',
      'CLS',
      'FCP',
      'TBT',
      'Long tasks',
      'Requests',
      'Bytes',
    ]);
    expect(c.runs).toBe(7);
  });

  test('a delta smaller than the spread is within noise', () => {
    const lcp = row(series, 'LCP');
    expect(lcp.baseline).toEqual(summarize(baselineLcp));
    expect(lcp.subject).toEqual(summarize(subjectLcp));
    expect(lcp).toMatchObject({ delta: -4, noise: 14, withinNoise: true });
  });

  test('a delta larger than the spread is not', () => {
    expect(row(series, 'FCP')).toMatchObject({ delta: 241, noise: 3, withinNoise: false });
  });

  test('noise is the larger of the two spreads', () => {
    const swapped: Series = { baseline: series.subject, subject: series.baseline };
    expect(row(swapped, 'LCP')).toMatchObject({ delta: 4, noise: 14 });
  });

  test('zero delta with zero spread is within noise', () => {
    expect(row(series, 'CLS')).toMatchObject({ delta: 0, noise: 0, withinNoise: true });
    expect(row(series, 'TBT')).toMatchObject({ delta: 0, noise: 0, withinNoise: true });
    expect(row(series, 'Long tasks')).toMatchObject({ delta: 0, noise: 0, withinNoise: true });
  });

  test('requests and bytes come from the totals', () => {
    expect(row(series, 'Requests')).toMatchObject({ delta: 1, noise: 0, withinNoise: false });
    const bytes = row(series, 'Bytes');
    expect(bytes.baseline.median).toBe(912_300);
    expect(bytes.subject.median).toBe(1_200_300);
    expect(bytes).toMatchObject({ delta: 288_000, noise: 17_950, withinNoise: false });
  });

  test('each metric reads its own field', () => {
    const one: Series = {
      baseline: [load({ lcp: 100, cls: 0.01, fcp: 50, tbt: 10, long: 1 })],
      subject: [load({ lcp: 130, cls: 0.05, fcp: 90, tbt: 110, long: 3 })],
    };
    const deltas = Object.fromEntries(compare(one).metrics.map((r) => [r.metric, r.delta]));
    expect(deltas.LCP).toBe(30);
    expect(deltas.CLS).toBeCloseTo(0.04);
    expect(deltas.FCP).toBe(40);
    expect(deltas.TBT).toBe(100);
    expect(deltas['Long tasks']).toBe(2);
    expect(compare(one).runs).toBe(1);
  });

  describe('the boundary', () => {
    // n = 3: p25 is the min and p75 the max, so the baseline spread is 10.
    const baseline = [100, 104, 110].map((lcp) => load({ lcp }));
    const against = (lcp: number) =>
      row({ baseline, subject: [lcp, lcp, lcp].map((v) => load({ lcp: v })) }, 'LCP');

    test('|delta| equal to noise is within noise', () => {
      expect(against(114)).toMatchObject({ delta: 10, noise: 10, withinNoise: true });
    });

    test('the sign of the delta does not matter', () => {
      expect(against(94)).toMatchObject({ delta: -10, noise: 10, withinNoise: true });
      expect(against(93)).toMatchObject({ delta: -11, noise: 10, withinNoise: false });
    });
  });

  describe('origins', () => {
    const origin = (name: string) => compare(series).origins.find((o) => o.origin === name);

    test('one row per origin seen on either side', () => {
      expect(
        compare(series)
          .origins.map((o) => o.origin)
          .sort(),
      ).toEqual([LOCAL, STRIPE].sort());
    });

    test('an origin on both sides has the median of each', () => {
      expect(origin(LOCAL)).toEqual({
        origin: LOCAL,
        baseline: { requests: 20, bytes: 912_300 },
        subject: { requests: 20, bytes: 912_300 },
      });
    });

    test('an origin present only in subject has a null baseline', () => {
      expect(origin(STRIPE)).toEqual({
        origin: STRIPE,
        baseline: null,
        subject: { requests: 1, bytes: 288_000 },
      });
    });
  });
});
