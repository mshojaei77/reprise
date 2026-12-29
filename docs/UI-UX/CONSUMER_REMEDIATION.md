# Reprise consumer remediation

Local production: `http://127.0.0.1:4173`, branch `rebuild`, Compose project `reprise-personal`. Existing database and model. The personal profile had 480 IMDb import rows, 480 current rated titles, and five confirmed past viewings with no known dates during acceptance. Feedback tests wrote only to a disposable local account.

## Performance evidence

Windows 11, Intel Core i7-13650HX, Docker Desktop Linux containers, production Next.js, Brave, existing local PostgreSQL catalog (1,280 media rows, 1,264 embeddings). The baseline image was also run on a loopback-only port with PostgreSQL transactions set to read-only. Timings below are from browser navigation dispatch to detection of a route-specific heading, first card, or chart. They include browser tool overhead, exclude artwork completion, and are not estimates of user-perceived click latency.

| Route | Baseline warm median / observed p95 | Final warm median / observed p95 | First final visit | Main change |
|---|---:|---:|---:|---|
| Home | >2,500 ms / >2,500 ms | 317 / 681 ms | 1,073 ms | Narrow SQL aggregation, cached ranking and revisits |
| Discover | >2,500 ms / >2,500 ms | 510 / 560 ms | 560 ms | Cached retrieval; no default catalog dump |
| Library | 554 / 803 ms | 503 / 605 ms | 605 ms | Default rating-date sorting uses projected state |
| Taste Profile | >2,500 ms / >2,500 ms | 267 / 303 ms | 303 ms | Uses cached taste independently of recommendations |
| Rewatch | 594 / 624 ms | 453 / 539 ms | 539 ms | Cached revisit and rewatch results |
| Statistics | 554 / 584 ms | 294 / 316 ms | 297 ms | Cached rating analytics; one distribution |
| Quick Add | 546 / 572 ms | 270 / 285 ms | 268 ms | Bounded personalized deck instead of loading a catalog grid |

Five navigation samples per completed route; p95 is the observed nearest-rank maximum. Slow baseline values are censored: two repeated attempts per route timed out waiting for primary content, and the original pre-change production run also showed no completed document for those routes at 12 seconds. The Home first visit follows a web rebuild; other first visits share the warmed app and PostgreSQL. Cross-route median and p95 figures are descriptive, not a load test.

`EXPLAIN (ANALYZE, BUFFERS)` on the personal semantic read query: **24,511 ms → 417 ms** in the final plan check. The baseline joined wide per-seed rows and rescanned the negative aggregate 794 times. Temporary blocks read fell from 7,198,275 to 1,867 in the final-image checks. The new query materializes narrow per-candidate similarity rows, aggregates on candidate ID, and joins display metadata afterward. The reranker now updates redundancy incrementally, and candidate scoring indexes learned features once per profile object.

Authenticated document TTFB samples were typically 20–111 ms in the final run. Other final primary-content medians: Diary 277 ms, Watchlist 277 ms, Settings 278 ms. A pass using actual in-app links and waiting for route content took 645–1,518 ms including input-tool overhead. One buffered browser trace per route found a single 50 ms long task on Discover and none on Home, Library, Taste, Statistics, Quick Add, Rewatch, or the sampled title. That browser pass found no browser-side provider metadata or local JSON API calls on those routes. Provider-hosted images still load separately. Server-side query/request counts, individual hydration costs, a statistically reliable browser p95, and fully cold database/model startup were not measured.

## Issue register

- **PERF-01 / 02 / 03 / 04 / 05:** query plan measured, per-profile revision caching added, route loading replaced with geometry-preserving skeletons. Expensive panels can stream separately. The cache uses authenticated profile, ledger/explicit-preference/catalog/embedding revisions, and policy version. Individual query counts, hydration and long-task timings were not isolated.
- **PERF-06 / QUICK-04 / AI-10:** optimistic card/deck updates with rollback, next-artwork preload, bounded queue, and idempotent recommendation writes. End-to-end server action verification passed; pointer-to-paint was not separately timed.
- **UX-01 / 02 / 03 / 04 / 08 / 09 / 11 / AI-05:** poster-first cards, stable title and action geometry, icon labels and one contextual menu. Direct actions differ across Discovery, Library, Watchlist and Rewatch.
- **UX-05 / 06 / 07 / 10 / AI-09:** Home offers a featured title and editorial taste strip; Discover offers search, facets, creators, novelty and separate pagination. The default Discover feed reserves Home's first ten picks. Home recent activity uses timestamped thumbnail rows with the original rating time from the ledger.
- **UX-12 / 15 / AI-01 / 02 / 03 / 04 / 06 / 07:** shared taste snapshot sets one summary and ordered core interests. Supporting examples are selected across distinct works. Confirmed choices and inferred interests remain separate. Engineering evidence is behind a disclosure. Motif granularity uses broad genres, subgenres and genre combinations.
- **UX-13 / 14:** platform-specific search shortcut and scrollable sticky sidebar. Ctrl+K verified in Brave.
- **UX-16:** Statistics uses two columns on desktop and one on mobile, with one rating histogram and rating-based breakdowns.
- **UX-17 / AI-08:** rated revisit picks and a revisit queue are available when viewing data is sparse. Confirmed history and dated ranking remain separate from rating-only suggestions.
- **QUICK-01 / 02 / 03 / 05:** discovery, imported-history review, and search modes; drag/swipe, visible buttons, keyboard controls, session totals and Undo. Real browser mouse-drag to review later and keyboard Undo verified without writing personal data. Persistent branches exercised through the production server actions.

## Functional acceptance

- A disposable local account exercised unknown-date confirmation, no invented rating/date, identical-request replay, dismissal, watchlist save/removal, Undo, explicit exclusions, recommendation refresh, private export, and history confirmation/exclusion with Undo. Reloaded server responses were checked. Disposable profile and its rows were removed after the run.
- Home layout checked at 1920×1080, 1648×928, 1440×900, 1280×800, 768×1024, and 390×844. No horizontal document overflow at those widths; the horizontal shelf scrolls independently. At 1440 px, first-shelf cards were aligned at 187 px wide. Quick Add controls measured 49 px on mobile. Physical touchscreen gesture behavior and a complete assistive-technology audit were not verified.
- Home, Discover, Library, Rewatch, Taste Profile, Statistics, Quick Add, Watchlist and Diary were updated. Settings and title details received simpler actions and hierarchy. Collection management and the standalone preference/history interfaces retain their existing workflows and shared styling. Additional open design details include pagination within a rolling Quick Add session, richer creator visuals, and active advanced-filter chips.
- Private viewport images use the `remediation-` prefix in `implementation-screenshots/`. Original reference images were preserved.
