# Watchify recommendation architecture

Watchify is a local profile-level recommender. It uses catalog metadata and one person's saved ratings, viewing decisions, and explicit preferences. The production path does not pool user histories, perform collaborative filtering, call a hosted LLM, or return calibrated probabilities.

## Production paths

### Personal discovery

`personalMatches` combines two candidate sources:

1. Structured retrieval over the local PostgreSQL catalog.
2. pgvector similarity against profile and title embeddings, when the optional local model has been provisioned and the catalog has been indexed.

The TypeScript taste model combines independent positive evidence, negative evidence, format-aware features, and explicit preference corrections. It down-weights correlated franchise or collection evidence so a cluster of related titles does not overwhelm unrelated interests. Watched, rated, hidden, dismissed, and watchlisted titles are removed according to the surface's eligibility policy.

Current profile-model revision: `multi-interest-taste-v13-community-neutral-default`. Embeddings use `sentence-transformers/all-MiniLM-L6-v2`, pinned at revision `c9745ed1d9f207416be6d2e6f8de32d1f16199bf`, with 384 dimensions. The model runs locally on CPU by default. It is an encoder for semantic retrieval, not a generative model.

Recommendation reasons are generated from the same retrieved evidence and are available on demand in the interface. They describe the evidence that contributed to a result; they are not causal explanations or probabilities.

### Rewatch

Rewatch uses confirmed personal history and a deterministic FastAPI score (`rewatch-rules-v2`). Its components include rating, repeated viewing, and time away. The score is a ranking signal, not a probability that someone will rewatch a title. Eligibility and cooldown rules are applied before results reach the page.

### Snapshots and updates

The app publishes versioned recommendation snapshots and keeps the existing projection and event ledger. A rating or preference update schedules a background refresh; ordinary page navigation reads the latest valid data and does not synchronously rebuild the full profile. Hiding or dismissing a title is applied immediately to eligibility.

### Community ratings

Where community ratings are available, Watchify can show same-title differences for context. The current ranking adjustment defaults to neutral; the available personal holdout did not demonstrate an improvement from adding community weight. See [evaluation and limitations](RECOMMENDER_EVALUATION.md).

## Experimental paths

`recommender/evaluation/benchmark.py` compares popularity, TF–IDF, MiniLM, implicit ALS, and a hybrid over one fixed candidate set. ALS is an offline experiment and is not a production signal. The reported MovieLens results are one chronological experiment on titles and genres; they do not prove the quality of Watchify's current personal discovery path.

`recommender/evaluation/rewatch_intent.py` is an experimental trainer for an observed future rewatch outcome. It is not connected to production and has no real-profile calibration result.

No RAG pipeline, hosted model endpoint, or LLM generation is part of the production recommendation path.

## Data flow

```mermaid
flowchart LR
  P[Optional metadata providers] --> N[Server-side normalization]
  N --> D[(Local catalog in PostgreSQL)]
  A[Local ratings and viewing ledger] --> T[Multi-interest profile and eligibility]
  D --> T
  D --> V[(pgvector title embeddings)]
  M[Optional local MiniLM encoder] --> V
  V --> C[Semantic candidates]
  T --> R[Structured retrieval, scoring, and diversity]
  C --> R
  R --> S[(Versioned local snapshots)]
  S --> W[Watchify UI]
```

## Narrative Genome direction

The current deterministic story features and provider provenance are the starting point for the [proposed Narrative Genome v2](NARRATIVE_GENOME.md). A new source acquisition, narrative storage or ranking subsystem must be validated independently. This proposal does not change the production ranker or assert a lift.
