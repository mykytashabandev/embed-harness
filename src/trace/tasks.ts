// Event shapes seen in out/trace-shop.json (quest 1.3 step 2):
//
// navigationStart  {cat:"blink.user_timing", ph:"R", ts, pid, tid, args:{frame, data:{documentLoaderURL}}}
//               two per load: about:blank (URL "") then the real one; use the last with a URL.
//               Its pid/tid are the page's main thread. Chrome may swap the renderer process on
//               navigation, so this beats TracingStartedInBrowser (which reports the pre-goto process).
// firstContentfulPaint  {cat:"loading,...", ph:"R", ts, args:{frame}}
// RunTask       {cat:"disabled-by-default-devtools.timeline", ph:"X", ts, dur, pid, tid}
//               ts and dur in microseconds; also emitted by the about:blank renderer, filter by pid+tid

// Trace event as written by Chrome. ts and dur are microseconds, absolute.
export interface TraceEvent {
  cat: string;
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: {
    frame?: string;
    data?: {
      documentLoaderURL?: string;
      frames?: { frame: string; parent?: string; isInPrimaryMainFrame?: boolean }[];
    };
  };
}

// Top-level main-thread task. Milliseconds, relative to navigationStart.
export interface Task {
  start: number;
  end: number;
  duration: number;
}

const mainFrame = (events: TraceEvent[]): string => {
  const started = events.find((e) => e.name === 'TracingStartedInBrowser');
  const frame = started?.args?.data?.frames?.find((f) => f.isInPrimaryMainFrame || !f.parent);
  if (!frame) throw new Error('Trace has no TracingStartedInBrowser; start tracing before goto');
  return frame.frame;
};

const navigation = (events: TraceEvent[]): TraceEvent => {
  const frame = mainFrame(events);
  const nav = events.findLast(
    (e) =>
      e.name === 'navigationStart' && e.args?.data?.documentLoaderURL && e.args.frame === frame,
  );
  if (!nav) throw new Error('Trace has no navigationStart; start tracing before goto');
  return nav;
};

export const mainThread = (events: TraceEvent[]): { pid: number; tid: number } => {
  const { pid, tid } = navigation(events);
  return { pid, tid };
};

export const timeOrigin = (events: TraceEvent[]): number => navigation(events).ts;

export const fcp = (events: TraceEvent[]): number | null => {
  const frame = mainFrame(events);
  const fcpEvent = events.find((e) => e.name === 'firstContentfulPaint' && e.args?.frame === frame);

  if (!fcpEvent) {
    return null;
  }

  return (fcpEvent.ts - timeOrigin(events)) / 1000;
};

export const mainThreadTasks = (events: TraceEvent[]): Task[] => {
  const { pid, tid } = mainThread(events);
  const origin = timeOrigin(events);

  const runs = events
    .filter(
      (e) =>
        e.name === 'RunTask' &&
        e.ph === 'X' &&
        e.pid === pid &&
        e.tid === tid &&
        e.dur !== undefined,
    )
    .sort((a, b) => a.ts - b.ts);

  const tasks: Task[] = [];
  let lastEnd = -Infinity;
  for (const e of runs) {
    const dur = e.dur ?? 0;
    const end = e.ts + dur;
    if (end <= lastEnd) continue; // nested inside a kept task
    lastEnd = end;
    tasks.push({ start: (e.ts - origin) / 1000, end: (end - origin) / 1000, duration: dur / 1000 });
  }
  return tasks;
};
