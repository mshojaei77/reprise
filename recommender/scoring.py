from __future__ import annotations

from datetime import datetime, timezone
from typing import Iterable, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

MediaType = Literal["movie", "series", "season", "episode"]
REWATCH_RANKING_VERSION = "rewatch-rules-v2"

def to_camel(name: str) -> str:
    first, *rest = name.split("_")
    return first + "".join(part.capitalize() for part in rest)


class WatchHistoryItem(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    media_id: UUID
    media_type: MediaType
    title: str = Field(min_length=1, max_length=200)
    rating: float | None = Field(default=None, ge=0, le=10)
    watch_count: int = Field(default=1, ge=1)
    unknown_date_watch_count: int = Field(default=0, ge=0)
    last_watched_at: datetime | None = None

    @field_validator("title")
    @classmethod
    def title_must_not_be_blank(cls, value: str) -> str:
        title = value.strip()
        if not title:
            raise ValueError("title must not be blank")
        return title

    @field_validator("last_watched_at")
    @classmethod
    def last_watched_at_must_include_timezone(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("lastWatchedAt must include a timezone")
        return value.astimezone(timezone.utc)


class ScoreBreakdown(BaseModel):
    rating: float
    rewatch_history: float = Field(alias="rewatchHistory")
    time_away: float = Field(alias="timeAway")


class RewatchRecommendation(BaseModel):
    media_id: UUID = Field(alias="mediaId")
    media_type: MediaType = Field(alias="mediaType")
    title: str
    score: float
    score_breakdown: ScoreBreakdown = Field(alias="scoreBreakdown")
    reasons: list[str]


def recommend_rewatches(
    history: Iterable[WatchHistoryItem],
    *,
    now: datetime | None = None,
    limit: int = 10,
    min_days_since_last_watched: int = 30,
) -> list[RewatchRecommendation]:
    if not 1 <= limit <= 50:
        raise ValueError("limit must be between 1 and 50")
    if not 0 <= min_days_since_last_watched <= 3650:
        raise ValueError("min_days_since_last_watched must be between 0 and 3650")

    current_time = now or datetime.now(timezone.utc)
    if current_time.tzinfo is None or current_time.utcoffset() is None:
        raise ValueError("now must include a timezone")
    current_time = current_time.astimezone(timezone.utc)

    recommendations: list[RewatchRecommendation] = []
    seen: set[UUID] = set()

    for item in history:
        key = item.media_id
        if key in seen:
            continue
        seen.add(key)

        days_away = (current_time - item.last_watched_at).days if item.last_watched_at else None
        if days_away is None and item.unknown_date_watch_count < 1:
            continue
        if days_away is not None and days_away < min_days_since_last_watched:
            continue

        rating_score = round((item.rating or 0) * 5, 2)
        repeat_score = min(max(item.watch_count - 1, 0), 3) * 10
        time_away_score = round(min(days_away, 365) / 365 * 20, 2) if days_away is not None else 0
        score = round(rating_score + repeat_score + time_away_score, 2)

        reasons: list[str] = []
        if item.rating is not None:
            reasons.append(f"You rated it {item.rating:g}/10")
        if item.watch_count > 1:
            reasons.append(f"You have watched it {item.watch_count} times")
        if days_away is None:
            reasons.append("You confirmed a past viewing; its date is unknown")
        elif days_away > 365:
            reasons.append("It has been over a year since your last watch")
        elif days_away == 1:
            reasons.append("It has been 1 day since your last watch")
        else:
            reasons.append(f"It has been {days_away} days since your last watch")

        recommendations.append(
            RewatchRecommendation(
                mediaId=item.media_id,
                mediaType=item.media_type,
                title=item.title,
                score=score,
                scoreBreakdown=ScoreBreakdown(
                    rating=rating_score,
                    rewatchHistory=repeat_score,
                    timeAway=time_away_score,
                ),
                reasons=reasons,
            )
        )

    recommendations.sort(
        key=lambda recommendation: (
            -recommendation.score,
            recommendation.title.casefold(),
            recommendation.media_type,
            recommendation.media_id,
        )
    )
    return recommendations[:limit]
