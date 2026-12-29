from __future__ import annotations

import os
import secrets
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, model_validator

from recommender.scoring import (
    REWATCH_RANKING_VERSION,
    RewatchRecommendation,
    WatchHistoryItem,
    recommend_rewatches,
    to_camel,
)
from recommender.models.registry import MODEL, load_encoder


RECOMMENDER_API_TOKEN = os.getenv("RECOMMENDER_API_TOKEN")

app = FastAPI(
    title="Reprise Recommender",
    version="1.0.0",
    description="Stateless, explainable recommendations for titles in a watch history.",
)


class EmbeddingRequest(BaseModel):
    texts: list[Annotated[str, Field(min_length=1, max_length=4000)]] = Field(min_length=1, max_length=16)


class EmbeddingResponse(BaseModel):
    model_revision: str = Field(serialization_alias="modelRevision")
    vectors: list[list[float]]


class RecommendationRequest(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    watch_history: list[WatchHistoryItem] = Field(max_length=500)
    limit: int = Field(default=10, ge=1, le=50)
    min_days_since_last_watched: int = Field(default=30, ge=0, le=3650)

    @model_validator(mode="after")
    def reject_duplicate_titles(self) -> "RecommendationRequest":
        keys = [item.media_id for item in self.watch_history]
        if len(keys) != len(set(keys)):
            raise ValueError("watchHistory must not contain duplicate titles")
        return self


class RecommendationResponse(BaseModel):
    ranking_version: str = Field(default=REWATCH_RANKING_VERSION, serialization_alias="rankingVersion")
    recommendations: list[RewatchRecommendation]


def require_service_token(
    authorization: Annotated[str | None, Header()] = None,
) -> None:
    if not RECOMMENDER_API_TOKEN:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Recommender service credentials are not configured",
        )

    expected = f"Bearer {RECOMMENDER_API_TOKEN}".encode()
    if authorization is None or not secrets.compare_digest(authorization.encode(), expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid service credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )


@app.get("/healthz")
def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/embeddings", response_model=EmbeddingResponse, dependencies=[Depends(require_service_token)])
def embed(payload: EmbeddingRequest) -> EmbeddingResponse:
    try:
        model = load_encoder()
    except (ImportError, OSError, RuntimeError) as error:
        raise HTTPException(status_code=503, detail="Local encoder is unavailable") from error
    vectors = model.encode(payload.texts, normalize_embeddings=True, show_progress_bar=False)
    return EmbeddingResponse(model_revision=MODEL.revision, vectors=vectors.tolist())


@app.post(
    "/v1/recommendations/rewatches",
    response_model=RecommendationResponse,
    dependencies=[Depends(require_service_token)],
)
def get_rewatch_recommendations(payload: RecommendationRequest) -> RecommendationResponse:
    return RecommendationResponse(
        recommendations=recommend_rewatches(
            payload.watch_history,
            limit=payload.limit,
            min_days_since_last_watched=payload.min_days_since_last_watched,
        )
    )
