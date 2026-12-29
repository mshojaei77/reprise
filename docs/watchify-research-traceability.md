# Watchify product research traceability

Internal checklist for the attached Spotify-inspired specification. Statuses distinguish current code evidence from completed implementation; they are not release claims.

| ID | Priority | Requirement | State | Evidence / next verification |
|---|---|---|---|---|
| P0-01 | P0 | Editable Cinema DNA and clear taste exclusions | Implemented | Event-ledger exclusion keeps ratings/history intact and filters excluded items from taste/story/creator learning; migration 0017, projection tests and read-only browser control check. |
| P0-02 | P0 | Optional feature-level rating feedback | Implemented | User-selected genres/themes/creators are validated against title metadata and persist as explicit interests; pure mapping tests pass. No real profile mutation was used for browser testing. |
| P0-03 | P0 | Persistent, personalized Cinema Mixes | Partial | Supported story interests now create persistent, weekly-refreshable mix identities with real representative artwork and pin/freeze/archive controls; scoped per-mix feedback and snapshots still need live validation. |
| P0-04 | P0 | Weekly discovery controls and stable refresh | Partial | Discover uses the production recommendation snapshot; add collection state and controls. |
| P0-05 | P0 | Snooze, skip, hide, not-interested and more/less feedback remain distinct | Partial | Skip is view-local; 30-day snooze and more/less signals persist separately from ratings; mix-scoped hide needs stable mix identity. |
| P0-06 | P0 | Smart Order and Smart Watchlists | Partial | Watchlist now has taste-ranked Smart Order, saved structured prompts, refresh/freeze/pin/archive and a production-ranked snapshot; Smart Enhance suggestions stay separate until accepted. Free-form semantic interpretation and live browser mutation checks remain. |
| P0-07 | P0 | Personalized Home modules and module ordering | Partial | Home shows production recommendations, mixes and rewatch; session filters now alter the recommendation slice, while module ordering remains fixed. |
| P0-08 | P0 | Long-term, temporary and aspirational user intent | Partial | Home session intent is URL-scoped and does not change saved Cinema DNA; aspirational preference lifecycle remains open. |
| P0-09 | P0 | Multi-interest, evidence-backed retrieval and calibrated relevant diversity | Partial | Existing snapshot ranker, explanations and diversity remain; extend with new feedback and quality checks. |
| P0-10 | P0 | Exposure and subsequent-outcome tracking | Partial | Event types exist, but visible impressions/positions/outcomes need a bounded consumer path. |
| P1-01 | P1 | Smart Order and Enhance for saved collections | Partial | Watchlist has taste-ranked Smart Order; manual collection details can request context-grounded suggestions and add them only after explicit acceptance. |
| P1-02 | P1 | Textual Cinema DNA grounded in numerical evidence | Partial | Current summary is short; add evidence-linked editable statements, no fabricated claims. |
| P1-03 | P1 | Cinema Radio from titles, people, studios, franchises, themes and interests | Partial | Title-seeded Discover view exists; broaden verified seeds and similarity modes. |
| P1-04 | P1 | Weekly Discoveries with persistent state | Partial | Uses the production recommender; add stable collection identity and controls. |
| P1-05 | P1 | FilmDNA creative relationship exploration | Open | Build from verified provider credits/IDs; label inferred thematic links separately. |
| P1-06 | P1 | Premiere Hub and explicit follows | Partial | Upcoming release view exists; add durable follows and relevant notifications/premiere grouping. |
| P1-07 | P1 | Responsive resizable desktop panels and contextual inspector | Open | Current shell is responsive but fixed; prototype accessible, persisted panel sizing without extra primary pages. |
| P1-08 | P1 | Ask Watchify with deterministic local retrieval | Open | No assistant surface yet; tools must use actual search, DNA, history and explanation services. |
| P2-01 | P2 | Verified, spoiler-aware Behind the Film | Open | Use sourced provider facts only; no generated production trivia. |
| P2-02 | P2 | Monthly, quarterly and annual Watchify Replay | Partial | Annual summary panel exists; add real-history periods and taste evolution. |
| P2-03 | P2 | Fair Cinema Blend and Movie Night | Open | Support consenting local profiles; no fabricated people or collaborative data. |
| P2-04 | P2 | Local-first MCP/application integrations | Open | Preserve read/write authorization boundaries; add only useful, tested interfaces. |
| P2-05 | Future | Cinema Twin | Deferred by specification | Requires a real, consenting multi-user population; do not simulate one. |
| SYS-01 | All | Unified versioned user representation shared by Home, Search, Mixes and Radio | Partial | `profileSnapshot`/`taste-model` are shared; extend with explicit and contextual evidence. |
| SYS-02 | All | Keep cinema knowledge, provider provenance and personal evidence distinct | Partial | TMDB-first provider features and evidence explanations exist; preserve source quality and permissions. |
| SYS-03 | All | Optimize long-term discovery success, not clicks or dwell time | Open | Define and evaluate accepted positive discoveries, repeated unwanted exposure and interest coverage. |
| SYS-04 | All | No fake users/results, no mandatory paid services, preserve archive and artwork | Constraint | Keep every new feature account-scoped, local-first and backed by real application data. |
