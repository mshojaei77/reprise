# Recommender evaluation

## Discovery ranking

The harness uses one fixed timestamp. It fits from prior positive interactions and ranks previously unseen items available at the cutoff. It does not assign negative training labels to unobserved titles. It reports Precision, Recall, NDCG and MAP at K, coverage, intra-list TF–IDF distance and novelty. All models see the same candidate set. The current ablations omit diversity or one score component at a time.

Input JSON contains `catalog` records (`id`, `text`, `availableAt`), and `events` (`user`, `item`, `at`, boolean `positive`). Timestamps must include their timezone. Use only text and availability known at the cutoff, and keep the held-out interactions separate from tuning.

```sh
mkdir -p data
python benchmarks/synthetic.py > data/synthetic.json
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 OPENBLAS_NUM_THREADS=1 \
  uv run --offline --project recommender --locked --group ml python -m recommender.evaluation.benchmark \
  data/synthetic.json --cutoff 2024-02-01T00:00:00Z -k 3
```

**Synthetic smoke:** all five baselines and all five ablations ran on four fictional profiles and six titles. This test checks wiring and contributes no evidence of real-world quality.

## Measured rating holdout: MovieLens 100K

[GroupLens MovieLens 100K](https://grouplens.org/datasets/movielens/100k/) was used under its published [research-use terms](https://files.grouplens.org/datasets/movielens/ml-100k-README.txt). No raw records, demographic data, or model fitted on these records are distributed. Citation: F. Maxwell Harper and Joseph A. Konstan, *The MovieLens Datasets: History and Context*, ACM TiiS 5(4), Article 19, 2015, [doi:10.1145/2827872](https://doi.org/10.1145/2827872).

The cutoff was `1998-02-01T00:00:00Z`, with 1,646 titles available and 100 returning holdout users sampled deterministically with seed 0. Prior ratings of at least 4/5 were positive evidence; all titles rated before the cutoff were excluded from that user's candidates. Holdout relevance means a later rating of at least 4/5, not a consumed recommendation or rewatch. Text contains titles and genres only; this does not evaluate plot embeddings.

Measured on Windows 11 x64, Intel Core i7-13650HX, CPython 3.13.13, and the pinned MiniLM revision on CPU. Rounded NDCG@10 / Recall@10:

- Popularity: **0.1703 / 0.0738**
- TF–IDF: **0.0435 / 0.0268**
- MiniLM: **0.0423 / 0.0376**
- ALS: **0.2033 / 0.1153**
- Hybrid: **0.2108 / 0.1258**

Hybrid without the diversity penalty reached **0.2186 NDCG@10**, while intra-list TF–IDF distance dropped from **0.9528** to **0.9363**. Without embeddings, NDCG was **0.2124**; without collaborative scoring, **0.1859**; without TF–IDF, **0.2118**; without popularity, **0.2115**. The strongest observed benefit came from collaborative scoring. This run does not support a ranking lift from title-and-genre embeddings, and the diversity results show a relevance trade-off. This is one chronological split without uncertainty intervals, not a final model selection or generalization claim.

## Live profile discovery

The app's current `personalMatches` path is not the benchmarked `hybrid-v1` model. It merges pgvector profile retrieval with structured catalog retrieval, applies `multi-interest-taste-v13-community-neutral-default` and explicit preferences, then performs collection / series-aware reranking. Evidence-based reasons are available on demand; the resulting relative score is not a calibrated probability. Community comparisons are shown for context, while the production ranking adjustment remains neutral because this holdout did not demonstrate a lift.

The MovieLens numbers above describe only the offline benchmark and do not establish quality for the single-profile production path. No production ranking lift or rewatch calibration is claimed; that requires consented, time-separated outcomes and a fixed evaluation protocol. No data from a personal profile is distributed by this report.

An opt-in local diagnostic lives in `src/lib/cinema/personal-recommendation-evaluation.integration.test.ts`. It runs only when `WATCHIFY_PERSONAL_EVALUATION=true` and a local profile username is configured in the web container. It reads rated movie and series evidence locally and prints aggregate metrics only; normal tests and CI skip it.

Download and verify the official `ml-100k.zip` separately (observed SHA-256 `50d2a982c66986937beb9ffb3aa76efe955bf3d5c6b761f4e3a7cd717c6a3229`). Convert and run offline:

```sh
python benchmarks/movielens_100k.py data/ml-100k.zip data/ml-100k-eval.json
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
  uv run --offline --project recommender --locked --group ml python -m recommender.evaluation.benchmark \
  data/ml-100k-eval.json --cutoff 1998-02-01T00:00:00Z -k 10 --max-users 100
```

## Rewatch modeling

Supply a local JSON array of snapshots with `asOf`, `observedThrough`, `nextRewatchAt` (nullable), `rating` (nullable), `watchCount`, `rewatchCount`, `daysSinceWatch`, and boolean `statedIntent`. Generate the feature variables from history available at `asOf`. Only supply a null outcome when the full follow-up window is observed. A purge gap keeps partly overlapping training windows out of the holdout. The report includes precision and recall at 0.5, average precision, and Brier score. This command does not calibrate or deploy the fitted model.

```sh
uv run --offline --project recommender --locked --group ml python -m recommender.evaluation.rewatch_intent \
  data/rewatch-snapshots.json --cutoff 2025-01-01T00:00:00Z --output data/rewatch-model.json
```

The trainer ran on a synthetic fixture in a container with `--network none`. No measured rewatch quality or calibration result is available. Production adoption needs real viewing history, a separately held calibration set, and evaluation at a prespecified horizon.

## Next acceptance gates

Before adopting Narrative Genome or any new ranking signal, freeze the current production revision and eligibility rules, define time-separated outcomes and candidate sets, and evaluate source coverage, evidence accuracy, spoiler handling, relevance, diversity, novelty, repetition, latency and resource cost. Record uncertainty, incomplete follow-up and missing coverage explicitly. Use opt-in local profiles and aggregate-only reports; keep personal data out of the repository. No new experiments were run for this documentation update. See [Narrative Genome design](NARRATIVE_GENOME.md).
