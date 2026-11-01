import type { Task } from './tasks.ts';

// A task is "long" when it exceeds this; TBT counts only the excess. Same threshold as the
// Long Tasks API and Lighthouse.
const LONG_TASK_MS = 50;

export const longTaskStats = (tasks: Task[]): { count: number; totalMs: number } => {
  const long = tasks.filter((t) => t.duration > LONG_TASK_MS);
  return { count: long.length, totalMs: long.reduce((sum, t) => sum + t.duration, 0) };
};

// Sum over tasks of the part over 50 ms, after clipping each task to [windowStart, windowEnd].
// Lighthouse uses FCP..TTI as the window; the caller passes FCP and the end of the last task.
export const totalBlockingTime = (
  tasks: Task[],
  windowStart: number,
  windowEnd: number,
): number => {
  let blocking = 0;
  for (const task of tasks) {
    const start = Math.max(task.start, windowStart);
    const end = Math.min(task.end, windowEnd);
    if (end > start) blocking += Math.max(0, end - start - LONG_TASK_MS);
  }
  return blocking;
};
