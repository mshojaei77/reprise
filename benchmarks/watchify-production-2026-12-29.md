# Watchify production performance, 2026-12-29

**Release gate: unverified.** Production Next.js 16.5.3 standalone build, Brave through Browse, Windows/Docker, Intel Core i7-13650HX (20 logical CPUs). Same browser profile and local PostgreSQL installation throughout; artwork worker was running. Browser caches were not cleared. Document navigation is distinct from a Next.js client transition.

## Route samples

These are individual document-navigation observations in milliseconds, not percentiles. Values are `TTFB / load event / FCP / browser API requests`. A dash means not observed. Browser API counts include artwork and depend on when resource timing was collected.

```text
Route             Before                After
/                 112/1255/1140/25      116/869/—/1
/settings         245/—/492/0            88/—/—/0
/statistics        30/148/112/0          42/131/—/0
/discover          43/357/344/15         41/142/—/0
/library           68/278/252/0          33/115/—/0
/quick-add         54/147/136/2          39/124/—/2
/taste             39/98/116/7           39/115/—/0
/watchlist         37/77/104/1           36/94/—/0
/rewatches         47/260/300/0          37/120/—/0
/diary            275/320/368/0          30/81/—/0
/calendar          44/115/120/0          29/116/—/0
/catalog           93/443/676/0          32/93/—/0
/history-import    45/161/144/0          31/105/—/0
/profile           77/154/132/0          30/129/—/0
/provider         109/450/424/0          48/197/—/0
/taste/refine       —                   37/193/—/0
```

All sampled document routes returned HTTP 200. Sidebar navigation from Home to Settings reached the Appearance controls in the production browser; this interaction was not timed. Next's production route inventory additionally includes `/catalog/[id]`, `/cinema/[mode]`, `/library/collections/[id]`, `/movie/[id]`, and `/tv/[id]`; these dynamic routes were not benchmarked. Search and additional detail experiences within those route families were not benchmarked either.

Seven repeated Settings navigations yielded TTFB samples of `92,147,35,29,25,24,35` before and `43,13,21,14,21,27,29` after: **35 → 21 ms median (40% lower)**. The sample is too small to treat a tail percentile as a release result. Baseline Settings document load events were not available in that repeated run. After the final build, repeated document load events were `553,620,519,506,478,473,541` ms; those do not measure primary content paint. An intermediate build registered one **11,240 ms** Settings document load during restart testing. The synchronous artwork index rebuild is still present in cache diagnostics and on cold misses; that long sample was not instrumented sufficiently to attribute its full duration.

## Changes and evidence

- **Settings and artwork queue:** A container-side scan found 39,360 artwork files; one sequential `stat` across those files took **50,605 ms**. Provider diagnostics now report the artwork worker's recorded inventory, and enqueue reads only provider status. Settings serves its account and appearance controls independently of artwork diagnostics. The delivery-cache inventory in the Artwork Cache panel still comes from the delivery cache.
- **Artwork:** A foreground request for a checkpointed variant can validate and read the asset before the full storage reconciliation completes. It still checks expiry, content type, size and digest through the disk reader. Cold misses and writes still wait for reconciliation. No matched artwork p95 or repeat-session hit rate was established.
- **Recommendations:** Default and expanded reads now share the same ranked result for a profile revision. Greedy reranking produces the same prefix at different requested depths. This removes one cause of redundant ranking and candidate retrieval; it does not remove catalog-wide revision queries or synchronous cold computation. No measured latency or holdout-quality delta is established.
- **PostgreSQL:** Representative Diary `EXPLAIN (ANALYZE, BUFFERS)` took **0.238 ms** on a query returning no matching dated events, with 24 shared buffer hits in execution. No new index was justified by this sample. Approximate catalog sizes were 1,280 media rows, 1,264 embeddings, 3,717 provider metadata rows, and 501 interaction events.
- **Docker:** Point-in-time baseline memory was 566 MiB for web, 278 MiB for artwork worker, 300 MiB for recommender, and 97 MiB for PostgreSQL, against a 7.61 GiB Docker limit. A post-restart sample taken during filesystem activity showed web at 98% CPU and 1.50 GiB. These snapshots are not controlled worker-interference comparisons.

## Verification and release gaps

The production build and TypeScript checks passed; the current full suite passes **113 tests across 33 files**, and full ESLint passes. The build still warns that dynamic artwork filesystem access widens Turbopack tracing. Database contents and worker services were kept in place during the web rebuild.

No acceptance claim is made for client-route p95, interaction feedback, cached API or recommendation p95, Quick Add transitions, cached search, primary content paint, fully cold load across every route, repeat-session artwork hit rate, CLS, external-provider independence or elimination of all duplicate work. A follow-up warm local artwork delivery p95 is reported below, but upstream-cold and mixed-source artwork performance are still unmeasured. Full browser traces, query counts, controlled outage/load scenarios, JS bundle comparison, and production recommendation quality comparison were not captured. The single browser route samples vary in request mix and should not be used to calculate route-by-route speedups.

`browser-performance.js` collects document timing, anonymized resource waterfall timings, server timing, long tasks and available paint/shift entries from a real browser. Evaluate it after each navigation and retain the output with the route pattern and test conditions. It is a collector, without automated navigation or release-budget enforcement.

## Follow-up runtime evidence

The web image was rebuilt from the current worktree and only the web service was restarted. Its health endpoint returned HTTP 200; the database, artwork worker and recommender container IDs were unchanged. Compose configuration validation passed. The running web process has delivery-cache writes disabled, matching its read-only `/assets` mount.

### Artwork

The current container DNS lookup for TMDB returned a public address, unlike the private answer observed earlier in this investigation. The SSRF guard remains enabled. A catalog-backed TMDB poster passed through `/api/assets` as a cold delivery variant and a warm in-memory hit:

```text
                       status  type         bytes    elapsed
cold delivery variant  200     image/webp   41,790   82.22 ms
warm delivery hit      200     image/webp   41,790    4.89 ms
```

The source file already existed in the worker-owned artwork directory; this is a cold variant conversion, not a cold upstream retrieval. Thirty subsequent warm requests returned valid images with zero failures: **3.64 ms median, 4.92 ms p95, 5.46 ms max**. The delivery variant was not written to the read-only mount. A separate reachable OMDb image also returned a valid image through the API. These checks cover known catalog sources, not every eligible artwork source.

The repeatable fixture runner `benchmarks/artwork-delivery.mjs` uses a catalog-backed image, sends requests only through the app's secured `/api/assets` path, refuses to run when delivery-cache writes are enabled, and fails if 30 warm requests include an image error or exceed the **30 ms p95** budget. It runs inside the existing web container without changing mounts:

```powershell
Get-Content benchmarks/artwork-delivery.mjs -Raw |
  docker exec -i reprise-personal-web-1 node --input-type=module -
```

The latest post-restart run selected an OMDb poster: first variant request **75.41 ms**, then **5.01 ms median / 7.31 ms p95 / 7.44 ms max** across 30 warm responses, with zero failures. The first request is reported separately; only the warm p95 is the local-delivery budget check.

### Initial anonymous local HTTP sample

Ten sequential requests per route were sent directly to the production web server without browser cookies. All 16 static routes returned HTTP 200. Values are nearest-rank p95 for time-to-headers and complete response-body time; with ten samples the p95 is the maximum. These are server HTTP timings, not browser navigation/content/render timings.

```text
Route             TTFB p95   Response p95
/                    55.55 ms      58.74 ms
/settings            16.75 ms      18.17 ms
/statistics           8.95 ms      10.06 ms
/discover            11.46 ms      28.40 ms
/library              9.98 ms      14.39 ms
/quick-add             9.20 ms      10.13 ms
/taste                 8.09 ms       8.87 ms
/watchlist             8.04 ms      13.66 ms
/rewatches            11.16 ms      12.02 ms
/diary                17.84 ms      19.12 ms
/calendar             22.79 ms     126.44 ms
/catalog              12.13 ms      13.14 ms
/history-import       10.13 ms      10.96 ms
/profile               8.87 ms       9.81 ms
/provider             20.67 ms      21.37 ms
/taste/refine         10.27 ms      11.13 ms
```

This sweep does not exercise authenticated browser state, dynamic detail/collection routes, client transitions, or visual readiness, and it is not comparable to the prior browser observations.

### Complete post-restart HTTP route inventory

`npm run perf:routes:local` gets read-only movie and TMDB detail fixtures from the existing local database, then runs `benchmarks/http-route-sweep.mjs` against the generated Next route manifest. It measures the first request to each route after the web-only restart and ten sequential warm requests per route. The runner exits nonzero for an incomplete route inventory, unexpected response status/shape, or a response budget failure. The configured **1,500 ms first-response and warm-response p95 ceilings are server-only smoke thresholds**; no source in this worktree specifies the exact browser P0 budgets, so they are not being presented as those product budgets.

All **21/21 page patterns** passed immediately after the web-only restart. Values below are milliseconds; each warm p95 is the nearest-rank maximum of ten sequential observations.

```text
Route                       First response  Warm TTFB p95  Warm response p95
/                                   141.90          26.12              26.87
/calendar                            84.59          30.41              72.78
/catalog                             24.46          27.94              28.71
/catalog/[id]                        48.96          20.08              32.43
/cinema/[mode]                       23.75          17.78              18.21
/diary                               10.94          19.63              20.15
/discover                            35.86          27.41              39.40
/history-import                      15.65          18.74              19.26
/library                             21.87          15.37              20.25
/library/collections/[id]            13.01          15.91              16.50
/movie/[id]                          27.25          19.59              20.70
/profile                             17.22          15.44              15.99
/provider                            21.59          27.67              28.62
/quick-add                           11.61          14.71              16.47
/rewatches                            9.93         179.92             180.72
/settings                            19.90         154.17             154.90
/statistics                          18.32          16.08              16.73
/taste                               22.14          24.18              25.03
/taste/refine                        17.29          16.95              19.40
/tv/[id]                             18.22          17.61              19.10
/watchlist                           19.67          10.98              15.47
```

These are unauthenticated server HTTP timings, not browser navigation, primary-content paint, interaction feedback, artwork readiness, or client hydration. There was no existing collection fixture; the collection pattern used a sentinel UUID and verified the streamed `NEXT_REDIRECT` response marker. That measures the unauthenticated redirect path, **not** authenticated collection content. Movie and TV routes likewise return their server shell; their client-side TMDB detail fetch and meaningful content readiness are not measured here. No matched before/after HTTP sweep exists, so do not interpret this table as a route speedup matrix.

### Recommendation refresh

After the web-only restart, the startup warm-up created one discovery snapshot within eight seconds. An aggregate database check found one profile, one snapshot, and one snapshot whose profile revision matched the current revision. Scheduler tests cover request coalescing and one trailing refresh when a mutation arrives during an active refresh. Mutations were not submitted to the personal database for this verification.

## Remaining release blockers

- Obscura refused localhost access at its private-network security boundary. No browser settings were weakened and no alternate browser was used to bypass that denial.
- No authenticated client-navigation, feedback, primary-render, Quick Add, layout-shift, or browser resource-timing matrix was collected. The exact browser budgets therefore remain unverified.
- The complete HTTP route-pattern inventory passed, but authenticated collection content, client-side movie/TV content, and browser-level route acceptance remain unmeasured. There is no matched before/after HTTP p95 matrix or controlled background-load/outage matrix.
- The private production recommendation path has no independent held-out outcomes. A ranking-quality comparison with the prior engine cannot be claimed from its current snapshot or from synthetic smoke data.
- Equivalent-dataset Windows-bind, Docker-volume and WSL-storage comparisons are not complete. Production storage mappings were not changed.

**Release gate remains open.** The passing local HTTP and artwork measurements are partial evidence, not substitutes for the missing browser, quality, and storage checks.
