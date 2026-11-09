# embed-harness

A CLI and GitHub Action that answers: what
does this third-party script do to a host page? Input: a script URL
or local bundle, plus a host-page fixture. It loads the page with and
without the script, many times, and reports the delta.

**Status: 1.4 injection.** `--script <url>` loads the fixture twice in fresh browsers, once as is (baseline) and once with the script tag injected into the HTML by the fixture server (`--position head-sync | head-async | body-end`), and prints both runs side by side. Bytes and request counts come from a raw CDP `Network` session per target, so cross-origin iframes are counted. Web vitals, FCP, TBT and the trace parser are unchanged from 1.3, except the parser now follows the main frame only.

```
Fixture     shop
Subject     https://js.stripe.com/v3/  (head-async)

Metric       Baseline   Subject     Delta
LCP          108 ms     72 ms       -36 ms
CLS          0.000      0.000       +0.000
FCP          106 ms     72 ms       -34 ms
TBT          0 ms       0 ms        +0 ms
Long tasks   0          0           +0
Requests     20         26          +6
Bytes        912.0 kB   1221.2 kB   +309.2 kB

Origin                     Baseline            Subject
http://localhost:4100       20 req  912.0 kB    20 req  912.1 kB
https://js.stripe.com      -                     3 req  289.7 kB
https://m.stripe.network   -                     2 req  18.8 kB
https://m.stripe.com       -                     1 req  0.6 kB

Traces      out/trace-shop-baseline.json, out/trace-shop-subject.json
```

Without `--script` it prints one run: title, LCP, CLS, long tasks, FCP, TBT, task stats, requests and bytes per origin.

## Run

Requires [Bun](https://bun.sh). First install downloads Chromium (~150 MB).

```sh
bun install
bun run measure --host shop
bun run measure --host shop --script https://js.stripe.com/v3/ --position head-async
bun test
bun src/cli.ts serve --host shop [--script <url>]   # keep the fixture up for Lighthouse
```

## Fixtures

Host pages live in `fixtures/<name>/` and are served from `http://localhost:4100/`.

- `shop`: a small storefront, ~900 KB. Hero image as the LCP element, 12 product cards, lookbook, newsletter form, self-hosted Inter. No lazy loading, so every run transfers the same bytes.
