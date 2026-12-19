import { describe, expect, test } from 'bun:test';
import type { Comparison, MetricRow, Summary } from '../runs/repeat.ts';
import { renderComparison } from './table.ts';

const s = (median: number, p75: number, spread: number): Summary => ({
  median,
  p25: p75 - spread,
  p75,
  min: median,
  max: p75,
  spread,
});

const row = (metric: MetricRow['metric'], b: Summary, sub: Summary): MetricRow => {
  const delta = sub.median - b.median;
  const noise = Math.max(b.spread, sub.spread);
  return { metric, baseline: b, subject: sub, delta, noise, withinNoise: Math.abs(delta) <= noise };
};

const comparison = (runs: number): Comparison => ({
  runs,
  metrics: [
    row('LCP', s(76, 80, 6), s(72, 82, 12)),
    row('Bytes', s(912_000, 912_000, 0), s(1_200_000, 1_201_000, 1_000)),
  ],
  origins: [
    { origin: 'https://js.stripe.com', baseline: null, subject: { requests: 3, bytes: 288_000 } },
  ],
});

describe('renderComparison', () => {
  test('cells read median (p75), noise is ±spread', () => {
    const out = renderComparison(comparison(7));
    expect(out).toContain('76 ms (p75 80 ms)');
    expect(out).toContain('±12 ms');
  });

  test('a delta within noise is marked ~ and explained below the table', () => {
    const out = renderComparison(comparison(7));
    expect(out).toContain('~ -4 ms');
    expect(out).toContain('~ LCP delta -4 ms is within run-to-run spread (±12 ms)');
    expect(out).not.toContain('~ Bytes');
  });

  test('one run: no p75, no marker, n/a note', () => {
    const out = renderComparison(comparison(1));
    expect(out).not.toContain('p75');
    expect(out).not.toContain('~');
    expect(out).toContain('Noise: n/a (1 run)');
  });

  test('origin seen only in subject reads - on the baseline side', () => {
    const line = renderComparison(comparison(7))
      .split('\n')
      .find((l) => l.startsWith('https://js.stripe.com'))!;
    expect(line).toMatch(/^https:\/\/js\.stripe\.com\s+-\s+3 req {2}288\.0 kB$/);
  });
});
