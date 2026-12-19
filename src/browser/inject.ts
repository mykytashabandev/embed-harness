export type Position = 'head-sync' | 'head-async' | 'body-end';

const PLACEMENT: Record<Position, { marker: string; async: boolean; last: boolean }> = {
  'head-sync': { marker: '</head>', async: false, last: false },
  'head-async': { marker: '</head>', async: true, last: false },
  'body-end': { marker: '</body>', async: false, last: true },
};

const escapeAttr = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

const createScript = (src: string, async: boolean): string =>
  `<script ${async ? 'async ' : ''}src="${escapeAttr(src)}"></script>`;

// `html` (a vendor install snippet from src/subjects.ts) is inserted verbatim; its own tags carry
// async/defer. Without it, a single <script src> is built from `src` and the position.
export const injectScript = (
  html: string,
  subject: { src: string; position: Position; html?: string },
): string => {
  const { marker, async, last } = PLACEMENT[subject.position];
  const matches = [...html.matchAll(new RegExp(marker, 'gi'))];
  const index = (last ? matches.at(-1) : matches[0])?.index;
  if (index === undefined) {
    throw new Error(`injectScript: no ${marker} for position ${subject.position}`);
  }
  const tag = subject.html ?? createScript(subject.src, async);
  return html.slice(0, index) + tag + html.slice(index);
};
