from datetime import datetime, timedelta, timezone
from uuid import UUID

from recommender.scoring import WatchHistoryItem, recommend_rewatches


NOW = datetime(2026, 12, 28, tzinfo=timezone.utc)


def item(
    media_id: int,
    title: str,
    *,
    rating: float | None = None,
    watch_count: int = 1,
    days_ago: int = 30,
) -> WatchHistoryItem:
    return WatchHistoryItem(
        mediaId=UUID(int=media_id),
        mediaType="movie",
        title=title,
        rating=rating,
        watchCount=watch_count,
        lastWatchedAt=NOW - timedelta(days=days_ago),
    )


def test_ranks_highly_rated_often_rewatched_and_overdue_titles_first() -> None:
    history = [
        item(1, "The favorite", rating=9, watch_count=4, days_ago=730),
        item(2, "A recent favorite", rating=10, watch_count=1, days_ago=60),
        item(3, "A low-rated old title", rating=2, watch_count=1, days_ago=900),
    ]

    recommendations = recommend_rewatches(history, now=NOW)

    assert [entry.media_id.int for entry in recommendations] == [1, 2, 3]
    assert recommendations[0].score == 95
    assert recommendations[0].score_breakdown.model_dump(by_alias=True) == {
        "rating": 45,
        "rewatchHistory": 30,
        "timeAway": 20,
    }


def test_excludes_titles_inside_the_cooldown_and_reports_grounded_reasons() -> None:
    history = [
        item(10, "Seen yesterday", rating=10, watch_count=5, days_ago=1),
        item(11, "Due for a revisit", rating=8.5, watch_count=2, days_ago=400),
    ]

    recommendations = recommend_rewatches(
        history,
        now=NOW,
        min_days_since_last_watched=30,
    )

    assert [entry.media_id.int for entry in recommendations] == [11]
    assert recommendations[0].reasons == [
        "You rated it 8.5/10",
        "You have watched it 2 times",
        "It has been over a year since your last watch",
    ]


def test_missing_rating_does_not_invent_a_rating_reason() -> None:
    recommendations = recommend_rewatches(
        [item(20, "Unrated title", days_ago=180)],
        now=NOW,
    )

    assert recommendations[0].score_breakdown.rating == 0
    assert recommendations[0].reasons == ["It has been 180 days since your last watch"]


def test_unknown_date_history_is_eligible_without_a_recency_claim() -> None:
    historical = WatchHistoryItem(
        mediaId=UUID(int=21),
        mediaType="movie",
        title="A remembered favorite",
        rating=9,
        watchCount=1,
        unknownDateWatchCount=1,
        lastWatchedAt=None,
    )

    recommendations = recommend_rewatches([historical], now=NOW)

    assert len(recommendations) == 1
    assert recommendations[0].score_breakdown.time_away == 0
    assert recommendations[0].reasons == [
        "You rated it 9/10",
        "You confirmed a past viewing; its date is unknown",
    ]


def test_known_recent_viewing_still_obeys_cooldown_when_unknown_history_exists() -> None:
    recent = WatchHistoryItem(
        mediaId=UUID(int=22),
        mediaType="movie",
        title="Recently seen",
        rating=10,
        watchCount=2,
        unknownDateWatchCount=1,
        lastWatchedAt=NOW - timedelta(days=5),
    )

    assert recommend_rewatches([recent], now=NOW) == []


def test_limit_is_applied_after_deterministic_ranking() -> None:
    history = [
        item(30, "Zulu", rating=8, days_ago=365),
        item(31, "Alpha", rating=8, days_ago=365),
        item(32, "Beta", rating=8, days_ago=365),
    ]

    recommendations = recommend_rewatches(history, now=NOW, limit=2)

    assert [entry.title for entry in recommendations] == ["Alpha", "Beta"]
