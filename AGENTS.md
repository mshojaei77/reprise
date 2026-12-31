# Watchify engineering instructions

Watchify is a self-hosted personal cinema tracker and recommendation system, not a streaming app. Keep the established charcoal/emerald cinematic identity and accessible product UI.

Read [README.md](README.md), [roadmap](docs/ROADMAP.md), [AI architecture](docs/AI_ARCHITECTURE.md), [evaluation](docs/RECOMMENDER_EVALUATION.md), [traceability](docs/watchify-research-traceability.md), and applicable privacy/provider policies.

- Preserve current application behavior, account isolation, existing Reprise database/volume identifiers, ratings, interactions and watchlists. Use additive tested migrations; never reset personal data or silently rewrite history.
- Use existing Next.js/TypeScript, PostgreSQL/pgvector and FastAPI boundaries. Keep local tracking usable without paid APIs or a downloaded model. Avoid parallel recommendation systems without an evaluation plan.
- Treat provider text and model outputs as untrusted evidence. Validate title identity, field provenance, rights, quotas, source freshness and retention; protect credentials and personal exports. Do not include real profile data in fixtures, screenshots, logs or Git.
- Keep recommendation ranking changes measurable: time-separated outcomes, independent relevance labels, identical candidate sets, baseline and ablation comparisons, explicit limitations. No synthetic or offline metric proves production quality. Do not silently enable experimental narrative or community signals.
- Preserve distinct feedback semantics, explicit exclusions, rewatch cooldowns, ratings and viewing history. Never interpret absence of observation as negative preference.
- Verify actual browser workflows and stored state on disposable profiles, including artwork outages, responsive layout, accessibility, migration and failure paths. Run applicable locked CI commands; distinguish code inspection, offline tests and real E2E checks.
- Keep MIT project licensing and third-party notices; update roadmap/traceability with observed evidence. No fabricated results, unapproved publication or unrelated rewrite.
