"""Structured taste baseline. Weights express heuristics, not probabilities."""

from collections import defaultdict
from dataclasses import dataclass
from typing import Iterable, Literal, Mapping


VERSION = "structured-taste-v1"


@dataclass(frozen=True, order=True)
class Feature:
    dimension: str
    value: str


@dataclass(frozen=True)
class Evidence:
    media_id: str
    features: tuple[Feature, ...]
    signal: Literal["favorite", "dislike"]


@dataclass(frozen=True)
class Preference:
    soft_weight: float = 0
    blocked: bool = False


@dataclass(frozen=True)
class FeatureEvidence:
    positive_count: int
    negative_count: int
    explicit: Preference


@dataclass(frozen=True)
class Taste:
    features: Mapping[Feature, FeatureEvidence]
    excluded_items: frozenset[str]


@dataclass(frozen=True)
class TasteScore:
    positive: float
    negative: float
    explicit: float
    negative_features: tuple[Feature, ...]
    excluded_by: tuple[str, ...]


def build_taste(
    evidence: Iterable[Evidence],
    preferences: Mapping[Feature, Preference] | None = None,
) -> Taste:
    preferences = preferences or {}
    positive: dict[Feature, set[str]] = defaultdict(set)
    negative: dict[Feature, set[str]] = defaultdict(set)
    excluded: set[str] = set()
    for interaction in evidence:
        counts = positive if interaction.signal == "favorite" else negative
        if interaction.signal == "dislike":
            excluded.add(interaction.media_id)
        for feature in interaction.features:
            counts[feature].add(interaction.media_id)

    return Taste(
        features={
            feature: FeatureEvidence(
                len(positive.get(feature, ())),
                len(negative.get(feature, ())),
                preferences.get(feature, Preference()),
            )
            for feature in sorted(positive.keys() | negative.keys() | preferences.keys())
        },
        excluded_items=frozenset(excluded),
    )


def score_candidate(
    taste: Taste,
    media_id: str,
    features: Iterable[Feature],
    *,
    min_distinct_dislikes: int = 2,
) -> TasteScore:
    if min_distinct_dislikes < 2:
        raise ValueError("learned avoidance requires corroboration")

    matches = sorted(set(features) & taste.features.keys())
    excluded_by = ["item"] if media_id in taste.excluded_items else []
    excluded_by.extend(
        f"{feature.dimension}:{feature.value}"
        for feature in matches
        if taste.features[feature].explicit.blocked
    )
    if excluded_by:
        return TasteScore(0, 0, 0, (), tuple(excluded_by))

    positive = negative = explicit = 0.0
    negative_features: list[Feature] = []
    for feature in matches:
        evidence = taste.features[feature]
        weight = evidence.explicit.soft_weight
        if weight:
            explicit += weight
        elif evidence.positive_count:
            positive += evidence.positive_count / (evidence.positive_count + 1)
        elif evidence.negative_count >= min_distinct_dislikes:
            negative -= evidence.negative_count / (evidence.negative_count + 1)
            negative_features.append(feature)

    return TasteScore(positive, negative, explicit, tuple(negative_features), ())
