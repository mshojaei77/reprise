from datetime import datetime, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from recommender import api


@pytest.mark.anyio
async def test_rewatch_endpoint_returns_camel_case_explanations(monkeypatch) -> None:
    monkeypatch.setattr(api, "RECOMMENDER_API_TOKEN", "test-token")

    async with AsyncClient(
        transport=ASGITransport(app=api.app),
        base_url="http://test",
    ) as client:
        response = await client.post(
            "/v1/recommendations/rewatches",
            headers={"Authorization": "Bearer test-token"},
            json={
                "watchHistory": [
                    {
                        "mediaId": "00000000-0000-0000-0000-000000000042",
                        "mediaType": "movie",
                        "title": "A favorite",
                        "rating": 9,
                        "watchCount": 3,
                        "lastWatchedAt": datetime(2024, 1, 1, tzinfo=timezone.utc).isoformat(),
                    }
                ],
                "limit": 5,
                "minDaysSinceLastWatched": 30,
            },
        )

    assert response.status_code == 200
    assert response.json()["rankingVersion"] == "rewatch-rules-v2"
    result = response.json()["recommendations"][0]
    assert result["mediaId"] == "00000000-0000-0000-0000-000000000042"
    assert result["scoreBreakdown"] == {
        "rating": 45,
        "rewatchHistory": 20,
        "timeAway": 20,
    }
    assert result["reasons"] == [
        "You rated it 9/10",
        "You have watched it 3 times",
        "It has been over a year since your last watch",
    ]


@pytest.mark.anyio
async def test_rewatch_endpoint_accepts_confirmed_history_without_a_viewing_date(monkeypatch) -> None:
    monkeypatch.setattr(api, "RECOMMENDER_API_TOKEN", "test-token")

    async with AsyncClient(
        transport=ASGITransport(app=api.app),
        base_url="http://test",
    ) as client:
        response = await client.post(
            "/v1/recommendations/rewatches",
            headers={"Authorization": "Bearer test-token"},
            json={
                "watchHistory": [
                    {
                        "mediaId": "00000000-0000-0000-0000-000000000043",
                        "mediaType": "movie",
                        "title": "A remembered favorite",
                        "rating": 9,
                        "watchCount": 1,
                        "unknownDateWatchCount": 1,
                        "lastWatchedAt": None,
                    }
                ]
            },
        )

    assert response.status_code == 200
    result = response.json()["recommendations"][0]
    assert result["scoreBreakdown"]["timeAway"] == 0
    assert result["reasons"] == [
        "You rated it 9/10",
        "You confirmed a past viewing; its date is unknown",
    ]


@pytest.mark.anyio
async def test_rewatch_endpoint_fails_closed_when_service_token_is_unconfigured(monkeypatch) -> None:
    monkeypatch.setattr(api, "RECOMMENDER_API_TOKEN", None)

    async with AsyncClient(
        transport=ASGITransport(app=api.app),
        base_url="http://test",
    ) as client:
        response = await client.post(
            "/v1/recommendations/rewatches",
            headers={"Authorization": "Bearer test-token"},
            json={"watchHistory": []},
        )

    assert response.status_code == 503


@pytest.mark.anyio
async def test_rewatch_endpoint_rejects_an_invalid_service_token(monkeypatch) -> None:
    monkeypatch.setattr(api, "RECOMMENDER_API_TOKEN", "test-token")

    async with AsyncClient(
        transport=ASGITransport(app=api.app),
        base_url="http://test",
    ) as client:
        response = await client.post(
            "/v1/recommendations/rewatches",
            headers={"Authorization": "Bearer wrong-token"},
            json={"watchHistory": []},
        )

    assert response.status_code == 401


@pytest.mark.anyio
async def test_unprovisioned_model_does_not_disable_rewatch_ranking(monkeypatch, tmp_path) -> None:
    monkeypatch.setattr(api, "RECOMMENDER_API_TOKEN", "test-token")
    monkeypatch.setenv("REPRISE_MODEL_DIR", str(tmp_path))
    headers = {"Authorization": "Bearer test-token"}
    async with AsyncClient(transport=ASGITransport(app=api.app), base_url="http://test") as client:
        embeddings = await client.post("/v1/embeddings", headers=headers, json={"texts": ["Test title"]})
        rewatches = await client.post(
            "/v1/recommendations/rewatches", headers=headers, json={"watchHistory": []},
        )
    assert embeddings.status_code == 503
    assert rewatches.status_code == 200
    assert rewatches.json()["recommendations"] == []
