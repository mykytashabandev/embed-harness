# Results 2026-12-19, CPU 4x

Five subjects from [`src/subjects.ts`](../../src/subjects.ts) on both fixtures, plus the A/A
check (`noop.js`, a one-line script on the fixture origin). Each series: one warm-up load, then
7 baseline/subject pairs in alternating order, fresh browser per load, CPU slowed 4x via CDP.
Machine: Apple Silicon laptop, home connection. Live subjects change; dates matter.

Delta = median(subject) − median(baseline). `~` = within noise (|delta| ≤ larger IQR).

| Subject    | Fixture | Bytes    | Requests | LCP               | TBT              | Long tasks |
| ---------- | ------- | -------- | -------- | ----------------- | ---------------- | ---------- |
| noop (A/A) | shop    | +0.3 kB  | +1       | ~ −4 ms (±28)     | ~ +0 ms          | ~ +0       |
| noop (A/A) | dawn    | +0.3 kB  | +1       | ~ +4 ms (±16)     | ~ +0 ms          | ~ +0       |
| stripe     | shop    | +1122 kB | +17      | **+308 ms** (±72) | ~ +0 ms          | +1         |
| stripe     | dawn    | +1121 kB | +17      | **+240 ms** (±36) | ~ +0 ms          | ~ +1       |
| sentry     | shop    | +56 kB   | +2       | **+80 ms** (±16)  | **+31 ms** (±13) | +1         |
| sentry     | dawn    | +56 kB   | +2       | **+104 ms** (±32) | **+40 ms** (±13) | +2         |
| recaptcha  | shop    | +474 kB  | +13      | ~ −8 ms (±8)      | **+75 ms** (±12) | +2         |
| recaptcha  | dawn    | +474 kB  | +13      | ~ −16 ms (±28)    | **+72 ms** (±30) | +2         |
| turnstile  | shop    | +344 kB  | +3       | ~ −4 ms (±20)     | ~ +0 ms          | ~ +0       |
| turnstile  | dawn    | +345 kB  | +3       | ~ −8 ms (±28)     | ~ +0 ms          | ~ +0       |
| youtube    | shop    | +1287 kB | +16      | ~ +16 ms (±16)    | ~ +0 ms          | ~ +0       |
| youtube    | dawn    | +1287 kB | +16      | +16 ms (±8)       | ~ +0 ms          | +1         |

Full tables per series: `<fixture>-<subject>.txt`. Raw loads: `runs-*.json`.
