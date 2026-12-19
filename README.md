# embed-harness

Measures what a third-party script or embed costs the page it is dropped into. It loads a host page with and without the subject, many times, in alternating order, and reports the difference only where it is larger than run-to-run noise. Chromium via Puppeteer and raw CDP. CLI only for now; the GitHub Action is not built yet.

## Finding, 2026-12-19

![Bytes added, LCP delta and TBT delta for five embeds on a Dawn-like storefront](docs/cost-vs-bytes.svg)

1. **Bytes don't predict cost.** The YouTube embed adds 1.3 MB and costs the host almost nothing. Sentry adds 56 kB and costs +104 ms LCP and +40 ms TBT.
2. **Render cost comes from where the tag sits.** Stripe and Sentry document a plain `<script>` in `<head>`. That blocks first paint: +240 ms (Stripe) and +104 ms (Sentry) to FCP and LCP on the Dawn-like page.
3. **Main-thread cost comes from where the code runs.** Work inside a cross-origin iframe (YouTube, Turnstile, most of Stripe) runs in another renderer process, so the host's TBT stays at 0. reCAPTCHA's `api.js` runs its bundle on the host thread: +72 ms TBT, although its LCP is unchanged.
4. **One run lies.** A single with/without pair once showed Stripe making LCP 36 ms _faster_. That was the cold first browser launch landing on the baseline. A warm-up load and alternating pairs remove it.

Median of 7 alternating pairs, CPU slowed 4×. `~` = within noise (|delta| ≤ the larger interquartile range of the two sides).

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

Per-series tables, origins and raw loads: [`results/2026-12-19-cpu4/`](results/2026-12-19-cpu4/). The A/A rows are the check that the harness finds no difference between identical pages.

## How it measures

1. The host page is a fixture served from `http://localhost:4100/`. The subject is injected into its HTML by the fixture server, at the position the vendor documents.
2. Every load gets a fresh browser and profile: no shared cache, cookies or service workers between runs.
3. One warm-up load is discarded, then `--runs` baseline/subject pairs run in alternating order, so drift (thermal, CDN, background load) hits both sides equally.
4. LCP and CLS come from `PerformanceObserver` injected before the page's own scripts. FCP, TBT and long tasks come from a Chrome trace of the main frame. Requests and bytes come from a CDP `Network` session per target, so iframe traffic is counted.
5. Per metric and side: median and p75 (nearest-rank, always a value that happened). Noise is the larger of the two interquartile ranges. A delta inside the noise is marked `~` and is not a finding; standard deviation is not used, because seven samples with one outlier make it meaningless.
6. `--cpu 4` slows the CPU as Lighthouse's mobile preset does. Without it, a fast laptop reports TBT 0 for almost everything.

## Limitations

- Lab numbers from one Apple Silicon laptop on a home connection. They show relative cost and mechanism, not what your users will see.
- TBT counts the host's main thread only. Work in cross-origin iframes runs in other processes and still costs the device CPU, memory and battery; that is not measured here.
- Desktop viewport 1366×768, CPU slowed 4×, no network throttling. The fixture is local; subjects load from their real CDNs.
- Live subjects change between days. Every result folder is dated.
- Shopify's app review measures an app as the change in Lighthouse performance score across Home, Product and Collection pages, weighted 17/40/43 ([docs](https://shopify.dev/docs/apps/build/performance/storefront)). This harness reports metric deltas on one page, so its numbers are not a Shopify score.
- `dawn` is a model of a Dawn homepage, not Dawn itself.

## Run

Requires [Bun](https://bun.sh). First install downloads Chromium (~150 MB).

```sh
bun install
bun run measure --host shop
bun run measure --host shop --script https://js.stripe.com/v3/ --position head-async --runs 7
bun run measure --host dawn --subject sentry --runs 7 --cpu 4
bun test
bun src/cli.ts serve --host shop [--script <url> | --subject <name>]   # keep the fixture up for Lighthouse
```

- `--script <url>` injects one `<script src>` at `--position` (`head-sync`, `head-async`, `body-end`).
- `--subject <name>` injects a vendor install snippet from [`src/subjects.ts`](src/subjects.ts) at the position its docs recommend (override with `--position`).
- `--cpu <n>` slows the CPU n times via CDP `Emulation.setCPUThrottlingRate`. Lighthouse's mobile preset uses 4. Without it, a fast laptop reports TBT 0 for most subjects.

## Subjects

Install snippets as each vendor documents them, with public test keys only, so anyone can rerun the numbers without an account.

| Name        | What loads                                                       | Key                                     | Position  |
| ----------- | ---------------------------------------------------------------- | --------------------------------------- | --------- |
| `stripe`    | `js.stripe.com/v3/` + `Stripe(pk)`                               | sample key from Stripe's docs           | head-sync |
| `sentry`    | CDN `bundle.tracing.min.js` 11.28.0 + `Sentry.init` with tracing | placeholder DSN                         | head-sync |
| `recaptcha` | `recaptcha/api.js` + v2 checkbox                                 | Google's documented test site key       | body-end  |
| `turnstile` | `turnstile/v0/api.js` + widget                                   | Cloudflare's documented always-pass key | body-end  |
| `youtube`   | the YouTube "Embed" iframe as generated                          | none                                    | body-end  |

## Fixtures

Host pages live in `fixtures/<name>/` and are served from `http://localhost:4100/`.

- `shop`: a small storefront, ~900 KB. Hero image as the LCP element, 12 product cards, lookbook, newsletter form, self-hosted Inter. No lazy loading, so every run transfers the same bytes.
- `dawn`: a storefront modelled on the structure and loading pattern of a Shopify Dawn-theme homepage: announcement bar, sticky header with custom elements, image banner with `srcset` and `fetchpriority="high"`, featured collection of 8 cards with hover images, image-with-text, collage, multicolumn, newsletter, footer. Seven deferred component scripts, critical CSS inline plus four stylesheets, below-the-fold images `loading="lazy"`. ~460 KB. Written for this repo, not Dawn source; Shopify's own storefront scripts are not included.

## Regenerate

```sh
for s in stripe sentry recaptcha turnstile youtube; do bun run measure --host dawn --subject $s --runs 7 --cpu 4; done
mkdir -p results/<date> && cp out/runs-dawn-*-cpu4.json results/<date>/
bun scripts/chart.ts results/<date> dawn   # rewrites docs/cost-vs-bytes.svg
```
