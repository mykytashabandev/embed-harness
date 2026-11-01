import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'puppeteer';
import type { TraceEvent } from './tasks.ts';

// Puppeteer's default list plus `loading`, which carries firstContentfulPaint.
const CATEGORIES = [
  '-*',
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'disabled-by-default-devtools.timeline.stack',
  'disabled-by-default-v8.cpu_profiler',
  'toplevel',
  'v8.execute',
  'blink.console',
  'blink.user_timing',
  'latencyInfo',
  'loading',
];

// Call before page.goto, otherwise navigationStart and TracingStartedInBrowser are missing.
export const startTrace = async (page: Page, file: string): Promise<void> => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.tracing.start({ path: file, categories: CATEGORIES });
};

// Returns the parsed events. The file on disk is the input for later quests.
export const stopTrace = async (page: Page): Promise<TraceEvent[]> => {
  const buffer = await page.tracing.stop();
  if (!buffer) throw new Error('Tracing produced no data');

  const parsed: unknown = JSON.parse(new TextDecoder().decode(buffer));
  const events = Array.isArray(parsed) ? parsed : (parsed as { traceEvents?: unknown }).traceEvents;
  if (!Array.isArray(events)) throw new Error('Trace has no traceEvents array');

  return events as TraceEvent[];
};
