# Narrative Genome v2 — proposed engineering direction

## Product distinction

Cinema DNA describes the user's learned taste. Narrative Genome describes the narrative characteristics of titles, with evidence and uncertainty. This proposal extends the existing story-theme rules in [story-themes.ts](../src/lib/cinema/story-themes.ts), provider feature provenance, local semantic index and multi-interest profile. At the inspected public main revision `96eda69`, no dedicated Narrative Genome v2 acquisition/storage subsystem is established by the repository tree. Any local experiments must be reconciled with the actual branch before marking milestones complete.

The goal is to learn why two superficially similar stories appeal differently, not simply match genres or invent plot facts. No hosted LLM, external corpus, new dependency or ranking change is required by this documentation.

## Proposed data contract

| Artifact | Required attributes |
| --- | --- |
| Source document | Canonical media ID, external identity, source URL/provider, language, source revision/date, rights/retention status, content hash |
| Narrative evidence | Document revision, evidence span or permitted reference, extraction method/version, confidence, ambiguity and spoiler tier |
| Feature record | Theme, narrative pattern, setting, character arc, tone, conflict or other validated dimension; distinguish explicit evidence from inference |
| Embedding | Source/content fingerprint, representation scope, encoder revision/dimension, chunking policy, generation timestamp |
| Acquisition job | State, lease, retry deadline, source budget, last error, idempotency key and terminal outcome |

Use stable media identity and explicit disambiguation rather than title-string matching. Source facts, derived interpretation and unknown fields remain separate. Store raw text only when permitted; preserve applicable attribution, reuse, deletion and retention obligations. Wikipedia/Wikidata or other public sources are candidates, not assumed unrestricted data. No bypassing quotas or access controls.

## Proposed processing pipeline

1. Prioritize user-rated titles, then watchlist and eligible catalog gaps, subject to source terms and request budgets.
2. Resolve and verify identity, including adaptations, remakes, translations and movie/series distinctions.
3. Acquire permitted evidence, validate revision and rights, normalize without silently inventing missing text.
4. Extract structured narrative features and spoiler-aware summaries only from allowed evidence; flag low confidence and conflicting sources.
5. Produce versioned local representations and evaluate retrieval independently; cap worker concurrency, persist retry deadlines and resume safely.
6. Build a shadow ranking path that compares equivalent candidate sets against the existing production ranker. Default to existing ranking; never treat missing narrative coverage as negative taste evidence.

## Acceptance gates

- Report actual identity accuracy, source coverage by format/language, rights status, acquisition failures and freshness, annotation agreement, evidence support and spoiler leakage.
- Evaluate sparse and uneven coverage, cross-format transfer, near duplicates, franchise bias, contradictory sources and unsupported features.
- Use consented, time-separated outcomes and fixed candidate sets for ranking experiments. Record NDCG/Recall, coverage, diversity, novelty, latency and resource cost. Separate synthetic checks from observed user outcomes.
- Do not claim recommendation lift from a handful of examples, an offline unrelated benchmark or an encoder similarity score.
- Keep production deployment opt-in and reversible until the agreed acceptance criteria and failure controls pass.

See [roadmap](ROADMAP.md) and [evaluation](RECOMMENDER_EVALUATION.md). This is a proposed design, not an implementation report.
