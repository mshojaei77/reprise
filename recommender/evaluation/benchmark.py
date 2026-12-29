"""Evaluate one historical snapshot against an identical available candidate pool."""

import argparse
from collections import Counter, defaultdict
from datetime import datetime
import json
from math import log2
from pathlib import Path
import platform
import random

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer

from recommender.evaluation.ranking import metrics
from recommender.hybrid import rank
from recommender.models.registry import MODEL, load_encoder


def evaluate(catalog, events, cutoff: str, k: int, semantic: bool = True, max_users: int | None = None):
    def timestamp(value):
        result = datetime.fromisoformat(value)
        if result.utcoffset() is None:
            raise ValueError("timestamps must include a timezone")
        return result

    cutoff_at = timestamp(cutoff)
    titles = {row["id"]: row for row in catalog if timestamp(row["availableAt"]) < cutoff_at}
    items = sorted(titles)
    indices = {item: index for index, item in enumerate(items)}
    train, holdout, observed = defaultdict(set), defaultdict(set), defaultdict(set)
    for event in events:
        if event["item"] not in titles:
            continue
        before = timestamp(event["at"]) < cutoff_at
        if before:
            observed[event["user"]].add(event["item"])
        if event["positive"] is True:
            target = train if before else holdout
            target[event["user"]].add(event["item"])
    users = sorted(train)
    eligible = [user for user in users if holdout[user] - observed[user]]
    if not eligible:
        raise ValueError("no returning users with previously unseen holdout items")
    if max_users is not None:
        if max_users < 1:
            raise ValueError("max_users must be positive")
        eligible = sorted(random.Random(0).sample(eligible, min(max_users, len(eligible))))
    popularity = Counter(item for seen in train.values() for item in seen)
    max_pop = max(popularity.values())
    plot = [titles[item]["text"] for item in items]
    content = TfidfVectorizer(token_pattern=r"(?u)\b\w+\b", dtype=np.float32).fit_transform(plot)
    distances = (content @ content.T).toarray() if len(items) <= 2000 else None
    embeddings = load_encoder().encode(plot, normalize_embeddings=True) if semantic else None

    collab = None
    rows = [i for i, user in enumerate(users) for _ in train[user]]
    cols = [indices[item] for user in users for item in sorted(train[user])]
    # Require at least three established users and two shared items before fitting.
    if sum(len(train[user]) >= 2 for user in users) >= 3 and sum(count >= 2 for count in popularity.values()) >= 2:
        from implicit.cpu.als import AlternatingLeastSquares
        matrix = csr_matrix((np.ones(len(rows), dtype=np.float32), (rows, cols)), shape=(len(users), len(items)))
        collab = AlternatingLeastSquares(factors=16, iterations=15, random_state=0, num_threads=1)
        collab.fit(matrix, show_progress=False)

    results = defaultdict(list)
    coverage = defaultdict(set)
    for user in eligible:
        candidates = set(items) - observed[user]
        seed = [indices[item] for item in sorted(train[user])]
        user_content = np.asarray((content @ content[seed].T).mean(axis=1)).ravel()
        scores = {
            "popularity": {item: popularity[item] / max_pop for item in candidates},
            "content": {item: float(np.clip(user_content[indices[item]], 0, 1)) for item in candidates},
        }
        if embeddings is not None:
            similarities = (embeddings @ embeddings[seed].T).mean(axis=1)
            scores["embedding"] = {item: float(np.clip(similarities[indices[item]], 0, 1)) for item in candidates}
        if collab is not None:
            raw = collab.item_factors @ collab.user_factors[users.index(user)]
            low, high = min(raw[indices[item]] for item in candidates), max(raw[indices[item]] for item in candidates)
            scores["collaborative"] = {item: float((raw[indices[item]] - low) / (high - low)) if high > low else 0.0 for item in candidates}

        def similarity(left, right):
            if distances is not None:
                return float(distances[indices[left], indices[right]])
            return float(content[indices[left]].multiply(content[indices[right]]).sum())

        weights = {"popularity": .1, "content": .4, "embedding": .4, "collaborative": .2}
        configurations = {name: ({name: 1.0}, 0.0) for name in scores}
        configurations["hybrid"] = (weights, .15)
        configurations["hybrid_without_diversity"] = (weights, 0.0)
        for component in ("embedding", "collaborative", "content", "popularity"):
            if component in scores:
                configurations[f"hybrid_without_{component}"] = ({**weights, component: 0.0}, .15)

        for name, (config, diversity) in configurations.items():
            ranking = [row.item for row in rank(candidates, scores, config, limit=k, similarity=similarity, diversity=diversity)]
            coverage[name].update(ranking)
            record = metrics(ranking, holdout[user] - observed[user], k)
            pairs = [1 - similarity(left, right) for i, left in enumerate(ranking) for right in ranking[i+1:]]
            record["diversity"] = sum(pairs) / len(pairs) if pairs else 0.0
            record["novelty"] = sum(-log2((popularity[item] + 1) / (len(users) + 1)) for item in ranking) / len(ranking)
            results[name].append(record)
    return {
        "cutoff": cutoff, "k": k, "users": len(eligible), "catalog": len(items),
        "embeddingRevision": MODEL.revision if embeddings is not None else None,
        "collaborativeAvailable": collab is not None,
        "runtime": {"python": platform.python_version(), "platform": platform.platform()},
        "metrics": {
            name: {**{key: sum(record[key] for record in records) / len(records) for key in records[0]},
                   "coverage": len(coverage[name]) / len(items)}
            for name, records in results.items()
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("--cutoff", required=True)
    parser.add_argument("-k", type=int, default=10)
    parser.add_argument("--no-semantic", action="store_true")
    parser.add_argument("--max-users", type=int)
    args = parser.parse_args()
    data = json.loads(args.fixture.read_text(encoding="utf-8"))
    print(json.dumps(evaluate(data["catalog"], data["events"], args.cutoff, args.k, not args.no_semantic, args.max_users), indent=2))
