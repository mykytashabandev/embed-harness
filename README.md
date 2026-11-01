# embed-harness

A CLI and GitHub Action that answers: what
does this third-party script do to a host page? Input: a script URL
or local bundle, plus a host-page fixture. It loads the page with and
without the script, many times, and reports the delta.

**Status: 1.3 trace.** The CLI serves a fixture, opens it in headless Chromium with page-side `PerformanceObserver`s and Chrome tracing on, and prints LCP, CLS (session windows, worst-window shifts with sources), FCP, TBT and main-thread task stats. TBT comes from the trace parser (`src/trace/`) and matches Lighthouse's within 1% on the same fixture (`--preset=desktop --throttling-method=provided`). Script injection comes next.

```
Fixture     shop
Title       Northwind Goods — Everyday objects, made well
LCP         104 ms  IMG[src=http://localhost:4100/img/hero.jpg]
CLS         0.000
Long tasks  0 (0 ms)
FCP         102 ms
TBT         0 ms
Tasks       488, long 0 (0 ms)  [observer: 0 (0 ms)]
Trace       16174 events -> out/trace-shop.json
```

## Run

Requires [Bun](https://bun.sh). First install downloads Chromium (~150 MB).

```sh
bun install
bun run measure --host shop
bun test
bun src/cli.ts serve --host shop   # keep the fixture up for Lighthouse
```

## Fixtures

Host pages live in `fixtures/<name>/` and are served from `http://localhost:4100/`.

- `shop`: a small storefront, ~900 KB. Hero image as the LCP element, 12 product cards, lookbook, newsletter form, self-hosted Inter. No lazy loading, so every run transfers the same bytes.
