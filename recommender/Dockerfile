# syntax=docker/dockerfile:1
FROM python:3.12-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.9.26 /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never uv sync --locked --no-dev --group ml

FROM python:3.12-slim AS runtime
LABEL org.opencontainers.image.source="https://github.com/mshojaei77/watchify"
WORKDIR /app
COPY --from=build /app/.venv .venv
COPY __init__.py api.py scoring.py taste.py hybrid.py ./recommender/
COPY models ./recommender/models
COPY evaluation ./recommender/evaluation
ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1
USER 10001:10001
EXPOSE 8000
CMD ["/app/.venv/bin/python", "-m", "uvicorn", "recommender.api:app", "--host", "0.0.0.0"]
