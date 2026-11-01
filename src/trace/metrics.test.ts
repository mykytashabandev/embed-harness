import { describe, expect, test } from 'bun:test';
import { longTaskStats, totalBlockingTime } from './metrics.ts';
import type { Task } from './tasks.ts';

const task = (start: number, duration: number): Task => ({
  start,
  duration,
  end: start + duration,
});

describe('longTaskStats', () => {
  test('counts tasks over 50 ms and sums their full durations', () => {
    const stats = longTaskStats([task(0, 30), task(100, 120), task(300, 80)]);
    expect(stats).toEqual({ count: 2, totalMs: 200 });
  });

  test('a task of exactly 50 ms is not long', () => {
    expect(longTaskStats([task(0, 50)])).toEqual({ count: 0, totalMs: 0 });
  });

  test('empty list', () => {
    expect(longTaskStats([])).toEqual({ count: 0, totalMs: 0 });
  });
});

describe('totalBlockingTime', () => {
  test('sums the part of each task over 50 ms', () => {
    expect(totalBlockingTime([task(100, 120), task(300, 80)], 0, 1000)).toBe(100);
  });

  test('a task of exactly 50 ms contributes 0', () => {
    expect(totalBlockingTime([task(100, 50)], 0, 1000)).toBe(0);
  });

  test('tasks before the window contribute 0', () => {
    expect(totalBlockingTime([task(0, 200)], 500, 1000)).toBe(0);
  });

  test('tasks after the window contribute 0', () => {
    expect(totalBlockingTime([task(1500, 200)], 500, 1000)).toBe(0);
  });

  test('a task straddling the window start counts only the part inside', () => {
    // 70..170 clipped to 100..170 = 70 ms, minus 50
    expect(totalBlockingTime([task(70, 100)], 100, 2000)).toBe(20);
  });

  test('a task straddling the window end counts only the part inside', () => {
    // 1900..2100 clipped to 1900..2000 = 100 ms, minus 50
    expect(totalBlockingTime([task(1900, 200)], 100, 2000)).toBe(50);
  });

  test('empty list', () => {
    expect(totalBlockingTime([], 0, 1000)).toBe(0);
  });
});
