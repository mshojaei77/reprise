# Reprise implementation ledger

Status checked against the local app at `http://127.0.0.1:4173` on 2026-12-29. The personal archive was preserved: 480 rated titles and five active `watch_date_unknown` viewing confirmations (not known watch dates). This browser pass submitted no preference, rating, watchlist, viewing, or feedback writes. Quick Add’s `S` skip and `Z` undo changed only local deck state.

## UX

- **UX-01 — Featured pick:** Home has one featured recommendation with a short reason and direct title link. Verified in the local browser.
- **UX-02 — Personalized shelf:** Home and Discover show a wider mix of profile matches with per-card reasons and direct feedback controls. Verified in the local browser.
- **UX-03 — Revisit shelves:** Rating-driven suggestions remain separate from the explicit revisit queue; the five date-unknown viewing confirmations are not treated as known watch dates. Ranking and suppression rules have regression coverage, and the Rewatch route was inspected in the local browser.
- **UX-04 — Recent activity:** Home shows recent recorded activity; ratings remain labeled as ratings rather than watches. Verified in the local browser.
- **UX-05 — Taste access:** Home and Profile link to learned taste and explicit-preference settings. Verified in the local browser.
- **UX-06 — Taste Profile:** Learned evidence, support, confidence, and source titles are visible; explicit interests have a separate panel. Verified in the local browser.
- **UX-07 — Preference editor:** Searchable choices and strength controls are present. Suggested defaults remain unsaved until a deliberate save; clearing all choices is distinguishable from never reviewing suggestions. UI and state logic tested; a save was not submitted on the personal profile.
- **UX-08 — Card feedback and Undo:** “Already watched,” “Not interested,” and watchlist controls are present; recommendation feedback has an Undo path. Controls were inspected but not submitted, to preserve the personal archive.
- **UX-09 — Shelf layout:** Artwork and explanatory copy are separate; recommendation cards keep consistent widths and shelves scroll horizontally. Verified in desktop and mobile captures.
- **UX-10 — Responsive and accessible controls:** At a 390 px CSS viewport, `documentElement.clientWidth` and `scrollWidth` both measured 373 px (the remaining 17 px is the vertical scrollbar), with no horizontal overflow; shelves scroll within their own region. Controls expose labels in the browser accessibility snapshot. Verified in the local browser.

## AI and recommendation behavior

- **AI-01 — Learned taste:** Distinct local ratings and positive signals contribute to a profile-level taste model. Covered by taste-model tests and the visible Taste Profile.
- **AI-02 — Negative evidence:** Low ratings and “not interested” remain separate from positive evidence and apply a bounded penalty. Covered by taste-model tests.
- **AI-03 — Explicit preferences:** User-confirmed choices are stored separately from learned taste; unreviewed suggestions are not persisted. An additive review marker preserves an intentional empty selection. State logic is tested; live saving was deliberately not performed on the personal profile.
- **AI-04 — Semantic retrieval:** Local embeddings use the pinned model revision and current title text; stale embedding rows are ignored. Production query path inspected and exercised through Discover.
- **AI-05 — Structured retrieval:** Catalog metadata can retrieve candidates independently of semantic embeddings. Production query path inspected and exercised through Discover.
- **AI-06 — Combined ranking:** Semantic and structured candidates are merged with source and score components. The displayed score is explicitly described as relative, not a probability. Verified in Discover.
- **AI-07 — Explanation grounding:** Recommendation reasons name story, theme, genre, or era interests; language and media format are not presented as learned story reasons. Regression test passes; live reasons inspected.
- **AI-08 — Candidate exclusions:** Titles already rated, watched, favorited, watchlisted, hidden, or marked not interested are excluded from personalized discovery. Production query path inspected.
- **AI-09 — Correlated evidence and diversity:** Related works receive reduced evidence weight, and reranking limits collection/series concentration. Covered by ranking tests.
- **AI-10 — Preference independence:** Learned taste remains visible and active when explicit preferences are absent or empty. State logic and Taste/Profile UI verified.
- **AI-11 — Explicit exclusions:** A saved “Exclude” preference removes matching candidates rather than silently changing learned evidence. Scoring logic covered by taste-model tests.
- **AI-12 — Unknown viewing dates:** “Already watched” maps to `watch_date_unknown`; it does not create a dated watch or rating. Interaction-state behavior is tested; live feedback was not submitted.
- **AI-13 — Rewatch boundary:** Rewatch ranking uses confirmed viewing history, not imported ratings. The personal profile has five active date-unknown viewing confirmations; they do not supply known watch dates.
- **AI-14 — Query edge cases:** UUID filtering and safe array interpolation have regression coverage; empty seed IDs are filtered before catalog lookup. Tests and live routes pass.
- **AI-15 — Locality and evidence limits:** Ranking and embeddings run locally; no hosted LLM or paid inference is required. Evaluation docs distinguish offline benchmark results from unmeasured production lift.

## Local verification

- `npm test` — 19 files, 69 tests passed.
- `npm run lint`, `npx tsc --noEmit`, `npm run build`, and `npm run db:check` — passed.
- The local Compose web image was rebuilt and only the web service recreated. Web, database, and recommender containers are healthy; the database and recommender were left untouched.
- Live routes returned HTTP 200: Home, filtered Discover, Library, Rewatch, Taste Profile, Statistics, Settings, and Quick Add (default and search modes). Console capture during the route pass returned no entries.
- Responsive Home checks at CSS viewport widths 1440, 1280, 767, and 390 had no document-wide horizontal overflow. The shelf scrolled independently at 390 px without moving the page; the taste sidebar was sticky at 1440 px and static at narrower widths.
- Quick Add keyboard `S` advanced the card and `Z` restored it; no persistent card action was invoked. Hovering a Home poster exposed its contextual controls. A story link in the Home sidebar opened the matching Discover filter; clicking its removable chip cleared the filter, and Enter on the chip was also verified.
- Fresh captures are in `implementation-screenshots/`: `verified-2026-12-29-home-desktop.png`, `verified-2026-12-29-home-mobile.png`, `verified-2026-12-29-discover-desktop.png`, `verified-2026-12-29-discover-mobile.png`, `verified-2026-12-29-library-desktop.png`, `verified-2026-12-29-quick-add-desktop.png`, `verified-2026-12-29-quick-add-mobile.png`, `verified-2026-12-29-rewatch-desktop.png`, `verified-2026-12-29-settings-desktop.png`, `verified-2026-12-29-statistics-desktop.png`, and `verified-2026-12-29-taste-desktop.png`. These are private local verification artifacts; do not publish them.

## Verification not performed

Preference saves, viewing confirmation, recommendation feedback, watchlist actions, and persistent Undo were not submitted against the personal account because they append to its history. Their UI and implementation were inspected, related behavior is covered by tests, and prior disposable-profile testing is recorded in `CONSUMER_REMEDIATION.md`. Physical touchscreen swipes and a complete assistive-technology audit remain unverified.

The checkout contains no `POLISH-01`–`POLISH-21` or `VERIFY-01`–`VERIFY-06` criterion list, so this ledger does not assign individual pass/fail results to those IDs. The observations above are limited to the named routes, interactions, and checks actually performed.
