# Reprise migration and release gates

The consolidation is on `rebuild`. The protected remote `main` baseline is `27a0e0a490202cde2a7c3e51b87799e1302d64ed`. The annotated `pre-merge-python-legacy` tag peels to `9b4054c0d859c386c5de5b2ef3dc2d8a7f44c096`.

## What migrated

- The Next.js App Router remains the web framework. Existing `/api/tmdb/*`, movie and TV detail routes remain available to explicitly opted-in legacy development sessions. The default local paths need no provider credentials.
- Drizzle migrations add canonical media IDs, a movie and series catalog with seasons and episodes, an interaction ledger, a current-state projection, local accounts, and revision-keyed pgvector embeddings. A source identifier is namespaced by provider and media kind.
- FastAPI serves deterministic, explainable rewatch scores and local sentence embeddings. The Taste page uses indexed favorite plots for personalized discovery. The separate offline evaluator trains ALS and evaluates hybrid ranking. The rewatch model trainer targets observed future outcomes and is not connected to production predictions.
- Compose starts a migration job, PostgreSQL, the recommender and Next.js. The database is on a named volume. Model and image directories are owner-controlled mounts. The [deployment runbook](deploy/README.md) includes backup and restore.

## Verified

- Real PostgreSQL with pgvector migrated successfully in the disposable Compose project. A PostgreSQL dump restored into a separate database.
- The [offline acceptance suite](deploy/offline-smoke.mjs) covered the local catalog with no provider credentials, blocked legacy routes, import replay, profile sign-in, private tracking, model-backed similarity, item hiding and persisted state after restarting the services.
- The pinned CPU embedding model loaded and generated vectors in a container with `--network none`. The evaluation protocol and measured results are in [the evaluation report](docs/RECOMMENDER_EVALUATION.md).

## Expanded Step 8 is open

- No legacy PiratePlay data has been imported. Its `watch_count` can mean a progress update, so it must not be expanded into fabricated watch or rewatch events. Current provider imports populate the catalog; account history translation and profile export/deletion still need implementation.
- Local ranking, learning and evaluation now have working paths, but production multi-dimensional affinity, item-item and ALS recommendations, calibrated rewatch predictions, and the complete suite of personalized feeds remain open. Real rewatch outcomes and held-out calibration are required for prediction claims.
- GitHub does not report a project-level license. Confirm ownership and the scope of licensing for the inherited source and assets before labeling the project itself open source. The [dependency and cost audit](docs/SELF_HOSTING_AND_COST.md) covers the libraries and runtimes separately.

Keep `main`, PiratePlay and `pirate-play-web` until the expanded release gates pass. If a replacement push is approved after validation, lease against the recorded pre-merge `main` SHA.
