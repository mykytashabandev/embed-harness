// Builds docs/cost-vs-bytes.svg from committed results: one row per subject, three panels
// (bytes added, LCP delta, TBT delta), so the reader sees that bar length in the first panel
// does not predict bar length in the other two. Usage: bun scripts/chart.ts [results dir] [host]
import fs from 'node:fs';
import path from 'node:path';
import type { Comparison, Metric } from '../src/runs/repeat.ts';

const dir = process.argv[2] ?? 'results/2026-12-19-cpu4';
const host = process.argv[3] ?? 'dawn';
const out = 'docs/cost-vs-bytes.svg';

interface Row {
  name: string;
  values: Record<'Bytes' | 'LCP' | 'TBT', { delta: number; withinNoise: boolean }>;
}

const rows: Row[] = fs
  .readdirSync(dir)
  .filter((f) => f.startsWith(`runs-${host}-`) && f.endsWith('.json') && !f.includes('-noop-'))
  .map((f) => {
    const run = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as {
      subject: { name: string };
      comparison: Comparison;
    };
    const pick = (m: Metric) => {
      const r = run.comparison.metrics.find((x) => x.metric === m)!;
      return { delta: r.delta, withinNoise: r.withinNoise };
    };
    return {
      name: run.subject.name,
      values: { Bytes: pick('Bytes'), LCP: pick('LCP'), TBT: pick('TBT') },
    };
  })
  .sort((a, b) => b.values.Bytes.delta - a.values.Bytes.delta);

const LABELS: Record<string, string> = {
  youtube: 'YouTube embed',
  stripe: 'Stripe.js',
  recaptcha: 'reCAPTCHA',
  turnstile: 'Turnstile',
  sentry: 'Sentry',
};

const panels = [
  { key: 'Bytes', title: 'Bytes added', fmt: (v: number) => `+${Math.round(v / 1000)} kB` },
  {
    key: 'LCP',
    title: 'LCP delta',
    fmt: (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(Math.round(v))} ms`,
  },
  {
    key: 'TBT',
    title: 'TBT delta',
    fmt: (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(Math.round(v))} ms`,
  },
] as const;

const W = 880;
const labelW = 130;
const gap = 24;
const panelW = (W - labelW - gap * 2) / 3;
const top = 84;
const rowH = 40;
const barH = 14;
const valueRoom = 64; // keeps the value label of the longest bar inside the panel
const H = top + rows.length * rowH + 44;

const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

let body = '';
panels.forEach((p, pi) => {
  const x0 = labelW + pi * (panelW + gap);
  const max = Math.max(1, ...rows.map((r) => Math.max(0, r.values[p.key].delta)));
  const scale = (panelW - valueRoom) / max;
  body += `<text x="${x0}" y="${top - 18}" class="head">${p.title}</text>`;
  body += `<line x1="${x0}" y1="${top - 6}" x2="${x0}" y2="${top + rows.length * rowH - 6}" class="axis"/>`;
  rows.forEach((r, ri) => {
    const v = r.values[p.key];
    const cy = top + ri * rowH + rowH / 2 - 6;
    const label = `${v.withinNoise ? '~ ' : ''}${p.fmt(v.delta)}`;
    if (v.withinNoise || v.delta <= 0) {
      body += `<text x="${x0 + 8}" y="${cy + 4}" class="muted">${esc(label)}</text>`;
      return;
    }
    const w = Math.max(4, v.delta * scale);
    body += `<path d="M${x0} ${cy - barH / 2} h${w - 4} a4 4 0 0 1 4 4 v${barH - 8} a4 4 0 0 1 -4 4 h${-(w - 4)} z" class="bar"><title>${esc(`${LABELS[r.name] ?? r.name}: ${label}`)}</title></path>`;
    body += `<text x="${x0 + w + 6}" y="${cy + 4}" class="value">${esc(label)}</text>`;
  });
});
rows.forEach((r, ri) => {
  const cy = top + ri * rowH + rowH / 2 - 6;
  body += `<text x="${labelW - 14}" y="${cy + 4}" class="name" text-anchor="end">${esc(LABELS[r.name] ?? r.name)}</text>`;
});

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Bytes added versus LCP and TBT cost for five embeds">
<style>
  svg { --surface: #ffffff; --text-primary: #191919; --text-secondary: #666666; --axis: #d9d9d9; --series-1: #257de0; }
  @media (prefers-color-scheme: dark) { svg { --surface: #0d1117; --text-primary: #efefef; --text-secondary: #9c9c9c; --axis: #3a3a3a; --series-1: #338ced; } }
  text { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; font-size: 13px; fill: var(--text-primary); }
  .title { font-size: 15px; font-weight: 600; }
  .head { font-weight: 600; }
  .muted, .note { fill: var(--text-secondary); }
  .note { font-size: 12px; }
  .bar { fill: var(--series-1); }
  .axis { stroke: var(--axis); stroke-width: 1; }
</style>
<rect width="100%" height="100%" fill="var(--surface)"/>
<text x="0" y="22" class="title">Bytes don't predict cost: five embeds on a Dawn-like storefront</text>
<text x="0" y="40" class="note">Median of 7 alternating pairs, CPU slowed 4×, ${esc(dir.split('/').pop() ?? '')}. ~ = within run-to-run noise.</text>
${body}
<text x="0" y="${H - 12}" class="note">Source: github.com/mykytashabandev/embed-harness, ${esc(dir)}</text>
</svg>
`;

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, svg);
console.log(`${out}  ${rows.length} subjects from ${dir} (${host})`);
