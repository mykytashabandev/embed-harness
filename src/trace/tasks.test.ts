import { describe, expect, test } from 'bun:test';
import { fcp, mainThread, mainThreadTasks, timeOrigin, type TraceEvent } from './tasks.ts';

const MAIN = { pid: 100, tid: 1 };
const OTHER_THREAD = { pid: 100, tid: 2 };
const BLANK_RENDERER = { pid: 200, tid: 1 };
const IFRAME_RENDERER = { pid: 300, tid: 1 }; // cross-origin iframe, own process (OOPIF)
const ORIGIN = 1_000_000; // µs

// Main frame is 'F'. Emitted once at Tracing.start, before any navigation.
const tracingStarted = (): TraceEvent => ({
  cat: 'disabled-by-default-devtools.timeline',
  name: 'TracingStartedInBrowser',
  ph: 'I',
  ts: ORIGIN - 10_000,
  ...BLANK_RENDERER,
  args: { data: { frames: [{ frame: 'F', isInPrimaryMainFrame: true }] } },
});

const nav = (ts: number, url: string, thread = MAIN, frame = 'F'): TraceEvent => ({
  cat: 'blink.user_timing',
  name: 'navigationStart',
  ph: 'R',
  ts,
  ...thread,
  args: { frame, data: { documentLoaderURL: url } },
});

const paint = (ts: number, thread = MAIN, frame = 'F'): TraceEvent => ({
  cat: 'loading,rail,devtools.timeline',
  name: 'firstContentfulPaint',
  ph: 'R',
  ts,
  ...thread,
  args: { frame },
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
const base = (): TraceEvent[] => [
  tracingStarted(),
  nav(ORIGIN - 5000, '', BLANK_RENDERER),
  nav(ORIGIN, 'http://x/'),
];

// What a subject like Stripe adds: a cross-origin iframe navigating later, in its own process.
const withIframe = (): TraceEvent[] => [
  ...base(),
  nav(ORIGIN + 400_000, '', IFRAME_RENDERER, 'I'),
  nav(ORIGIN + 400_100, 'https://m.stripe.network/inner.html', IFRAME_RENDERER, 'I'),
];

describe('mainThread', () => {
  test('uses the pid/tid of the last navigationStart with a URL', () => {
    expect(mainThread(base())).toEqual(MAIN);
  });

  test('throws without a navigation', () => {
    expect(() => mainThread([tracingStarted(), run(ORIGIN, 10)])).toThrow(/navigationStart/);
  });

  test('throws when tracing started after goto (no TracingStartedInBrowser)', () => {
    expect(() => mainThread([nav(ORIGIN, 'http://x/')])).toThrow(/TracingStartedInBrowser/);
  });

  test('ignores a later iframe navigation in another process', () => {
    expect(mainThread(withIframe())).toEqual(MAIN);
  });
});

describe('timeOrigin', () => {
  test('is the ts of the real navigationStart', () => {
    expect(timeOrigin(base())).toBe(ORIGIN);
  });

  test('ignores the about:blank navigation even when it comes last', () => {
    const events = [
      tracingStarted(),
      nav(ORIGIN, 'http://x/'),
      nav(ORIGIN + 100, '', BLANK_RENDERER),
    ];
    expect(timeOrigin(events)).toBe(ORIGIN);
  });

  test('is the main frame navigation, not a later iframe one', () => {
    expect(timeOrigin(withIframe())).toBe(ORIGIN);
  });
});

describe('fcp', () => {
  test('is ms relative to navigationStart', () => {
    expect(fcp([...base(), paint(ORIGIN + 111_337)])).toBeCloseTo(111.337);
  });

  test('is null when missing', () => {
    expect(fcp(base())).toBeNull();
  });

  test("uses the main frame's paint, not an iframe's", () => {
    const events = [
      ...withIframe(),
      paint(ORIGIN + 20_000, IFRAME_RENDERER, 'I'),
      paint(ORIGIN + 50_000),
    ];
    expect(fcp(events)).toBe(50);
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
