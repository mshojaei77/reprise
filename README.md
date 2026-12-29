# Watchify — Cinema, tuned to you.

A self-hosted movie and TV recommendation system built around a question ratings alone cannot answer: **what would you watch again?**

Finishing a title, loving it, recommending it to someone else, and wanting to revisit it are different observations. Watchify records each separately. The web app is the interface for collecting those signals and inspecting what the recommender does with them.

## What runs today

- **Local tracker:** owner-created profiles, a PostgreSQL catalog, title-level tracking, and an append-only interaction ledger. Movies, series, seasons, and episodes have separate identities.
- **Explainable rewatches:** a versioned FastAPI ranker returns numeric contributions and reasons based on logged activity. `rewatch-rules-v1` allocates up to 50 points to rating, 30 to repeat viewing, and 20 to time away. It applies a cooldown and filters hidden and not-interested titles. This index is not a probability.
- **Semantic retrieval:** a pinned 384-dimensional MiniLM model runs directly in Sentence Transformers on CPU. Indexed plots are compared with pgvector cosine distance. The Taste page shows explicit signals and recommends unseen titles with an indexed favorite as evidence. The catalog can run without the model; indexing is an explicit operation.
- **Offline experimentation:** chronological evaluation compares popularity, TF–IDF, MiniLM, Implicit ALS, and weighted hybrid ranking. A separate experimental scikit-learn training command targets a completed rewatch within 90 days. Neither experiment supplies a production predicted probability.

```text
Local exports ─────► PostgreSQL catalog ───► Next.js catalog / private tracker
                           │                       │
                           │                      events ───► ledger + projection
                           │                       │
   pinned MiniLM ─► FastAPI encoder ─► pgvector    └──► FastAPI rewatch ranking
                           │
  historical snapshots ───┴──► offline baselines, hybrid ranking and ablations
```

In the experimental hybrid, each generator supplies a normalized score and preserves its own contribution: `score = Σ(wᵢ × scoreᵢ) / Σ(wᵢ)`. Diversification subtracts a configurable penalty for similarity to already selected items. Explicit exclusions run first. ALS is fitted only when the evaluation data contains multiple active profiles and item overlap; content and semantic retrieval do not require multiple profiles. See [AI architecture](docs/AI_ARCHITECTURE.md) for what is and is not connected to the tracker.

## Self-host it

Install Docker Engine with Compose. Copy `.env.example` to `.env`, then set distinct random values for `POSTGRES_PASSWORD` and `RECOMMENDER_API_TOKEN`.

```sh
docker compose up -d --build
docker compose ps
docker compose run --rm --no-deps migrate node deploy/create-profile.mjs alice
```

Open [localhost:3000](http://localhost:3000) and sign in with the generated password. Compose starts the migration, database, recommender, and web app. Only the web port is published. The default binds to loopback; configure HTTPS and secure cookies before opening it to other hosts.

Import catalog entries from local JSON or CSV, IMDb exports, Letterboxd CSV, or a supported Trakt JSON export shape. These imports copy **catalog data**, not inferred viewing history or ratings. Example JSON:

```json
[
  {
    "id": "my-film",
    "kind": "movie",
    "title": "My Film",
    "overview": "An astronaut explores an abandoned station."
  }
]
```

```sh
docker compose run --rm --no-deps -T migrate node deploy/import-catalog.mjs json - < titles.json
```

### Provision semantic search

On the host, from the repository root, install uv and Python 3.11–3.13 (3.12 matches the container). Allow connectivity for the one-time setup:

```sh
uv sync --project recommender --locked --group ml
HF_HUB_DISABLE_XET=1 HF_HUB_DISABLE_TELEMETRY=1 uv run --project recommender --locked --group ml python -m recommender.models.registry provision
docker compose run --rm --no-deps migrate node deploy/index-catalog.mjs
```

The model files are approximately 92 MB. Plan for several GB of disk for images and Python dependencies, in addition to your catalog and database. CPU is the default. Docker uses a read-only mount of `data/models/`; the model cache is not part of Git. [Model card](docs/MODEL_CARD.md) documents the selected revision, license, limits, and offline verification.

### Evaluate and operate it

- [Recommender evaluation](docs/RECOMMENDER_EVALUATION.md): chronology, ablations, and a measured MovieLens 100K rating holdout. Hybrid reached **0.211 NDCG@10**, compared with **0.203** for ALS and **0.170** for popularity. The run did not validate rewatch prediction.
- [Deployment runbook](deploy/README.md): imports, indexing, training, health checks, logs, backups, restore, updates, and shutdown.
- [Self-hosting and costs](docs/SELF_HOSTING_AND_COST.md): runtime licenses, optional provider boundaries, and network requirements.
- [Migration and release gates](MIGRATION.md): what remains before release.

**Roadmap:** complete the inspectable multi-dimensional taste dashboard, wire the hybrid discovery and collaborative generators into live feeds, and validate any rewatch probability on real historical outcomes. Synthetic fixtures establish that the pipelines run; they do not establish ranking quality.
