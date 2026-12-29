"""Transparent fusion and deterministic diversity reranking."""

from dataclasses import dataclass
from math import isfinite
from typing import Callable, Mapping


RANKING_VERSION = "hybrid-v1"


@dataclass(frozen=True)
class RankedItem:
    item: str
    score: float
    contributions: dict[str, float]
    sources: dict[str, float]


def rank(
    candidates: set[str],
    generators: Mapping[str, Mapping[str, float]],
    weights: Mapping[str, float],
    *,
    limit: int,
    excluded: set[str] | None = None,
    similarity: Callable[[str, str], float] | None = None,
    diversity: float = 0.0,
) -> list[RankedItem]:
    if not 0 <= diversity <= 1 or limit < 1:
        raise ValueError("invalid ranking cutoff or diversity")
    if any(not isfinite(weight) or weight < 0 for weight in weights.values()):
        raise ValueError("generator weights must be finite and nonnegative")
    eligible = candidates - (excluded or set())
    active = {name: scores for name, scores in generators.items() if scores and weights.get(name, 0) > 0}
    total_weight = sum(weights[name] for name in active)
    remaining = {}
    for item in eligible:
        sources = {name: scores[item] for name, scores in active.items() if item in scores}
        if any(not isfinite(value) or not 0 <= value <= 1 for value in sources.values()):
            raise ValueError("generator scores must be normalized to [0, 1]")
        contributions = {name: value * weights[name] / total_weight for name, value in sources.items()}
        remaining[item] = RankedItem(item, sum(contributions.values()), contributions, sources)

    selected: list[RankedItem] = []
    while remaining and len(selected) < limit:
        def sort_key(candidate: RankedItem) -> tuple[float, str]:
            redundant = max((similarity(candidate.item, item.item) for item in selected), default=0.0) if similarity else 0.0
            return (-(candidate.score - diversity * max(0.0, min(1.0, redundant))), candidate.item)

        chosen = min(remaining.values(), key=sort_key)
        if selected and diversity and similarity:
            redundant = max(similarity(chosen.item, item.item) for item in selected)
            penalty = -diversity * max(0.0, min(1.0, redundant))
            chosen = RankedItem(chosen.item, chosen.score + penalty, {
                **chosen.contributions, "diversity": penalty,
            }, chosen.sources)
        selected.append(chosen)
        del remaining[chosen.item]
    return selected
