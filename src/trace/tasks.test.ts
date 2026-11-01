import { describe, expect, test } from 'bun:test';
import { fcp, mainThread, mainThreadTasks, timeOrigin, type TraceEvent } from './tasks.ts';

const MAIN = { pid: 100, tid: 1 };
const OTHER_THREAD = { pid: 100, tid: 2 };
const BLANK_RENDERER = { pid: 200, tid: 1 };
const ORIGIN = 1_000_000; // µs

const nav = (ts: number, url: string, thread = MAIN): TraceEvent => ({
  cat: 'blink.user_timing',
  name: 'navigationStart',
  ph: 'R',
  ts,
  ...thread,
  args: { frame: 'F', data: { documentLoaderURL: url } },
});

const paint = (ts: number): TraceEvent => ({
  cat: 'loading,rail,devtools.timeline',
  name: 'firstContentfulPaint',
  ph: 'R',
  ts,
  ...MAIN,
  args: { frame: 'F' },
});

const run = (ts: number, dur: number, thread = MAIN): TraceEvent => ({
  cat: 'disabled-by-default-devtools.timeline',
  name: 'RunTask',
  ph: 'X',
  ts,
  dur,
  ...thread,
});

// about:blank navigation on another renderer, then the real one on MAIN.
const base = (): TraceEvent[] => [nav(ORIGIN - 5000, '', BLANK_RENDERER), nav(ORIGIN, 'http://x/')];

describe('mainThread', () => {
  test('uses the pid/tid of the last navigationStart with a URL', () => {
    expect(mainThread(base())).toEqual(MAIN);
  });

  test('throws without a navigation', () => {
    expect(() => mainThread([run(ORIGIN, 10)])).toThrow(/navigationStart/);
  });
});

describe('timeOrigin', () => {
  test('is the ts of the real navigationStart', () => {
    expect(timeOrigin(base())).toBe(ORIGIN);
  });

  test('ignores the about:blank navigation even when it comes last', () => {
    const events = [nav(ORIGIN, 'http://x/'), nav(ORIGIN + 100, '', BLANK_RENDERER)];
    expect(timeOrigin(events)).toBe(ORIGIN);
  });
});

describe('fcp', () => {
  test('is ms relative to navigationStart', () => {
    expect(fcp([...base(), paint(ORIGIN + 111_337)])).toBeCloseTo(111.337);
  });

  test('is null when missing', () => {
    expect(fcp(base())).toBeNull();
  });
});

describe('mainThreadTasks', () => {
  test('converts µs to ms relative to navigationStart', () => {
    const tasks = mainThreadTasks([...base(), run(ORIGIN + 10_000, 2_500)]);
    expect(tasks).toEqual([{ start: 10, end: 12.5, duration: 2.5 }]);
  });

  test('ignores other threads and other renderers', () => {
    const tasks = mainThreadTasks([
      ...base(),
      run(ORIGIN + 1000, 100, OTHER_THREAD),
      run(ORIGIN + 2000, 100, BLANK_RENDERER),
      run(ORIGIN + 3000, 100),
    ]);
    expect(tasks.map((t) => t.start)).toEqual([3]);
  });

  test('ignores events that are not RunTask ph X', () => {
    const tasks = mainThreadTasks([
      ...base(),
      { ...run(ORIGIN + 1000, 100), name: 'Layout' },
      { ...run(ORIGIN + 2000, 100), ph: 'B' },
      run(ORIGIN + 3000, 100),
    ]);
    expect(tasks.map((t) => t.start)).toEqual([3]);
  });

  test('sorts by start', () => {
    const tasks = mainThreadTasks([...base(), run(ORIGIN + 5000, 100), run(ORIGIN + 1000, 100)]);
    expect(tasks.map((t) => t.start)).toEqual([1, 5]);
  });

  test('drops tasks nested in a kept task, including a chain of siblings', () => {
    const tasks = mainThreadTasks([
      ...base(),
      run(ORIGIN, 10_000), // parent 0..10
      run(ORIGIN + 1000, 1000), // child 1..2
      run(ORIGIN + 3000, 1000), // child 3..4, ends before parent: nested
      run(ORIGIN + 10_000, 1000), // back-to-back sibling 10..11, kept
    ]);
    expect(tasks.map((t) => [t.start, t.end])).toEqual([
      [0, 10],
      [10, 11],
    ]);
  });

  test('keeps tasks before navigationStart with negative start', () => {
    const tasks = mainThreadTasks([...base(), run(ORIGIN - 2000, 500)]);
    expect(tasks[0]?.start).toBe(-2);
  });
});
