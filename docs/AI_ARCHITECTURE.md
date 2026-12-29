# AI architecture

## Production paths

Next.js owns the catalog and profile session. The ledger records likes, favorites, ratings, started and completed views, completed rewatches, abandonment, and stated intent independently. Interaction writes resolve the profile from its local session and commit the event and current-state projection together. FastAPI receives only the data needed for ranking and is reachable on the private Compose network.

- **Rewatch:** previously completed titles, with hidden / not-interested filters, minimum time away, rating points, bounded repeat history, and bounded time away. An explicit ranking version and score decomposition travel with the response.
- **Semantic similarity:** MiniLM converts title and overview into a normalized vector, indexed per title and exact model revision. Retrieval uses pgvector cosine distance and ignores rows whose source text no longer matches. It does not infer a taste preference or explain a causality from cosine distance.
- **Personal discovery:** `personalMatches` combines profile-level semantic retrieval with a structured catalog-query channel. It learns from distinct ratings and explicit signals, reduces correlated episode / collection evidence, and keeps low-rated evidence separate from positive evidence. Confirmed explicit preferences add a separate score or exclusion; they are never inferred from ratings. Candidate sources and score components remain inspectable.
- **Feed boundaries:** Home, Discover, and Taste Profile use the personal discovery ranking for different jobs: a focused next-watch pick, a searchable catalog with explainable candidates, and a view of the evidence behind the profile. Rewatch ranking remains separate and can only use confirmed viewing history.
- **Diversity and exclusion:** personalized discovery excludes rated, confirmed-watched, watchlisted, hidden, and not-interested titles. A second pass limits collection / series concentration and penalizes feature overlap; it trades some relevance for a broader shelf.
- **Cold start:** the local catalog works without history, and an indexed title can show semantic neighbors without an account. The rewatch feed stays empty before there is eligible history.
- **Private explicit preferences:** a per-profile editor writes only after the user saves. A review marker distinguishes an intentional empty selection from untouched suggestions, and is included in the private profile export.

## Experimental paths

`multi-interest-taste-v1` is the versioned profile model used by production discovery. Positive and negative evidence stay separate; correlated items are down-weighted, established positive interests shield features, and explicit exclusions take precedence. This is a profile-level content recommender, not collaborative evidence.

`hybrid-v1` combines normalized component scores and retains raw generator scores plus weighted contributions. The benchmark includes popularity, TF–IDF content, semantic profile similarity and collaborative ALS. Positive-only ALS input and a cohort-size / overlap guard limit when collaborative scoring is available. The diversity term subtracts the maximum similarity to any title already selected, scaled by a configurable weight. The benchmark is deterministic and applies the same cutoff and candidate pool to every baseline.

`logistic-rewatch-90d-v1` predicts an **observed** repeat view in the next 90 days from point-in-time features. It uses stated intent as one feature, not the label, and discards incomplete outcome windows. Model parameters are portable JSON, not executable pickle. It is not used to serve probabilities. It still needs real, eligible viewing observations, a calibration split, and prospective validation.

The benchmarked ALS path is not a production signal: the personal installation does not pool user histories or claim collaborative evidence. Production ranking quality and rewatch calibration still need locally collected, consented, time-separated outcomes. No RAG system, LLM, or hosted inference is involved.
