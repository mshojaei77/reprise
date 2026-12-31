# Watchify roadmap

**Cinema, tuned to you.** Watchify is a personal movie, TV and anime tracker and discovery application, not a streaming or playback service.

This is the canonical public roadmap, not a release schedule. Existing behavior is grounded in the source at `96eda69`; the [research traceability ledger](watchify-research-traceability.md) retains finer-grained implementation evidence. No fresh runtime checks were run for this documentation change. Unchecked milestones are proposed, not shipped.

## Existing beta foundation

- Self-hosted local profiles, ratings, history, watchlists, favorites, collections and export.
- Home, Discover, Quick Add, Library, Watchlist, Rewatch, Cinema DNA, Diary, Statistics and Settings; contextual title and collection pages.
- Structured retrieval and optional local MiniLM embeddings; editable multi-interest Cinema DNA, distinct feedback and time-limited preferences.
- Cinema Mixes, Weekly Discoveries, Premiere Radar, Cinema Radio, creator discovery and Smart Watchlists. Some advanced collection and mix workflows remain partial; consult the traceability ledger.
- IMDb import/sync review with explicit revision-checked application; series-level TV tracking.
- Same-origin artwork delivery, bounded caches, optional provider integrations and read-only local MCP tools.
- Synthetic public demo fixtures and historical offline recommendation experiments, not evidence of production ranking lift.

## Milestone 1 — A reliable daily cinema workspace

- [ ] Verify a clean-room Compose install, account setup, import/export, additive migrations and backup/restore. Preserve existing Reprise volume/project identities and all user history.
- [ ] Verify responsive poster shelves, image fallbacks, hero layout, keyboard access, clear icon labels and contrast across desktop and mobile widths; no repeated/empty shelves presented as useful results.
- [ ] Validate artwork recovery on missing and expired source URLs, temporary provider failures, quota limits and reloads. Respect per-provider retention and attribution rules.
- [ ] Verify Quick Add, watchlist, status/rating consistency, diary and statistics time axes (including empty months), rewatch cooldowns and coherent pending/error states.
- [ ] Run cross-browser end-to-end flows using disposable profiles and synthetic media; publish reproducible performance and accessibility checks.

## Milestone 2 — Better personal recommendations

- [ ] Establish a reproducible time-separated personal evaluation, with consented local-only data, fixed eligibility and candidate sets, and a documented cutoff. Compare the current production ranker with simple popularity, content and preference baselines.
- [ ] Improve independent evidence aggregation, negative signals, franchise bias, creator/format affinity and confidence-aware exploration. Do not equate missing feedback with dislike.
- [ ] Validate taste horizons, explicit exclusions, distinct snooze/skip/hide actions and contextual intent. Reconcile snapshot refreshes with immediate eligibility changes.
- [ ] Improve Cinema Mixes, Weekly Discoveries, contextual Home, Cinema Radio, Smart Watchlists and explainable discovery without presenting relative scores as calibrated probabilities.
- [ ] Measure relevance, diversity, novelty, coverage, repetition and exposure-to-outcome metrics; publish sample sizes and uncertainty. Keep community adjustments neutral unless held-out outcomes justify a change.

## Milestone 3 — Narrative Genome v2 (experimental direction)

- [ ] Inventory actual metadata and narrative coverage; confirm title identity across movie, TV and anime records, provider rights, language, revision and source timestamps.
- [ ] Build rights-aware narrative ingestion, durable bounded jobs, idempotent revisions, provenance, source-level confidence and deletion/retention handling.
- [ ] Evaluate narrative themes, character arcs, emotional tone, setting, conflict, structure and pacing on independently reviewed examples. Distinguish inferred features from source facts; mark missing evidence as unknown.
- [ ] Separate full-plot internal representations from spoiler-safe public descriptions; validate long-document embedding strategy and cross-format coverage.
- [ ] Compare narrative-enriched retrieval and ranking against the frozen production baseline, test sparse/biased coverage and rollback. Enable production ranking only after prespecified evidence gates pass.
- [ ] Document measured limitations, acquisition quotas, maintenance cost and source licensing. See [Narrative Genome design](NARRATIVE_GENOME.md).

## Milestone 4 — Cinema discovery and library depth

- [ ] Refine cross-title, creator, thematic and contextual discovery; add flexible mix controls and evidence-grounded explanations without requiring a hosted model.
- [ ] Improve library search, collection organization, optional availability, account-scoped export and restore. Keep ratings and viewing events authoritative.
- [ ] Extend integrations only after verifying current provider terms, credentials, quotas, field provenance and graceful offline behavior. Do not persist restricted content.
- [ ] Validate rewatch intent separately from discovery ranking, using actual subsequent outcomes and correct observation windows. Preserve current deterministic baseline until alternatives are supported.

## Milestone 5 — Stable self-hosted release

- [ ] Pass locked web/Python tests, lint, type checks, schema checks and build; verify migrations and real clean-room browser workflows.
- [ ] Document operational diagnostics, cache/storage limits, data protection, model provenance, upgrade and rollback.
- [ ] Run authorization, session isolation, dependency, URL-fetch and secret-redaction checks; maintain MIT and third-party notices.
- [ ] Release versioned reproducible artifacts only after acceptance gates; report actual results, unresolved limitations and supported deployment configurations.

See [AI architecture](AI_ARCHITECTURE.md), [evaluation](RECOMMENDER_EVALUATION.md), [privacy](PRIVACY.md), [provider policies](METADATA_PROVIDERS.md) and [deployment](../deploy/README.md).
