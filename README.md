# embed-harness

A CLI and GitHub Action that answers: what
does this third-party script do to a host page? Input: a script URL
or local bundle, plus a host-page fixture. It loads the page with and
without the script, many times, and reports the delta.

**Status: 1.5 repeat.** With `--script`, every measurement is one discarded warm-up load, then `--runs <n>` pairs in alternating order (baseline, subject, baseline, subject), each in a fresh browser and profile. The table shows median and p75 (nearest-rank) per side, the delta of medians, and noise: the larger of the two interquartile ranges. A delta with `|delta| <= noise` is marked `~` and is not a finding. Results go to `out/runs-<host>.json`.

Stripe.js, head-async, 7 pairs, 2026-12-19:

```
Metric       Baseline                  Subject                     Delta         Noise
LCP          68 ms (p75 68 ms)         64 ms (p75 68 ms)           ~ -4 ms       ±4 ms
CLS          0.000 (p75 0.000)         0.000 (p75 0.000)           ~ +0.000      ±0.000
FCP          65 ms (p75 66 ms)         64 ms (p75 67 ms)           ~ -2 ms       ±4 ms
TBT          0 ms (p75 0 ms)           0 ms (p75 0 ms)             ~ +0 ms       ±0 ms
Long tasks   0 (p75 0)                 0 (p75 0)                   ~ +0          ±0
Requests     20 (p75 20)               26 (p75 26)                   +6          ±0
Bytes        912.0 kB (p75 912.0 kB)   1249.3 kB (p75 1250.1 kB)     +337.2 kB   ±1.6 kB

Origin                     Baseline            Subject
http://localhost:4100       20 req  912.0 kB    20 req  912.1 kB
https://js.stripe.com      -                     3 req  317.8 kB
https://m.stripe.network   -                     2 req  18.8 kB
https://m.stripe.com       -                     1 req  0.6 kB
```

The same script as `head-sync`: LCP and FCP +144 ms (±40 ms), bytes identical. In 1.4 a single pair showed Stripe making LCP 36 ms _faster_; that was the cold first browser launch landing on the baseline. The warm-up and alternating order remove it.

A/A check: `--script http://localhost:4100/noop.js --runs 7` (a one-line script on the fixture origin) reports every metric within noise except its own request (+1, +0.3 kB).

Without `--script` it prints one run: title, LCP, CLS, long tasks, FCP, TBT, task stats, requests and bytes per origin.

## Run

Requires [Bun](https://bun.sh). First install downloads Chromium (~150 MB).

```sh
bun install
bun run measure --host shop
bun run measure --host shop --script https://js.stripe.com/v3/ --position head-async --runs 7
bun test
bun src/cli.ts serve --host shop [--script <url>]   # keep the fixture up for Lighthouse
```

## Fixtures

Host pages live in `fixtures/<name>/` and are served from `http://localhost:4100/`.

- `shop`: a small storefront, ~900 KB. Hero image as the LCP element, 12 product cards, lookbook, newsletter form, self-hosted Inter. No lazy loading, so every run transfers the same bytes.
