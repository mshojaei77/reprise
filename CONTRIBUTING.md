# Contributing to Watchify

Focused fixes, accessibility work, provider improvements, and recommendation changes are welcome. Before a substantial feature or architectural change, open an issue to align on the user problem and data-safety expectations.

## Development setup

Requirements: Node.js 24 and npm. Docker Compose is used for PostgreSQL and the local recommendation service.

```sh
npm ci
cp .env.example .env
```

The unit suite, lint, database-schema check, and production build do not require a personal database or provider credentials:

```sh
npm test
npm run lint
npm run db:check
npm run build
```

The FastAPI recommender tests use the locked `uv` environment:

```sh
uv sync --project recommender --locked --group dev
uv run --project recommender --locked --group dev pytest -q
```

For full local browser testing, configure distinct random `POSTGRES_PASSWORD` and `RECOMMENDER_API_TOKEN` values in `.env`, then use `docker compose up -d --build --wait`. Keep the Compose project identity stable for a database that already contains personal data; see [upgrading](MIGRATION.md).

## Contribution guidelines

- Keep personal profile data, `.env`, databases, model caches, and screenshots from real accounts out of issues and commits.
- Use synthetic fixtures for tests. Tests must not require a developer's personal archive.
- Preserve source attribution and provider-specific caching or retention terms.
- Do not add a hosted AI service or paid dependency as a requirement for local tracking.
- For recommendation changes, state the candidate set, time cutoff, baseline, and limitations; do not describe an offline score as proof of production quality.
- Add tests for changed behavior and keep migrations additive. Never reset a user's database to make a test pass.

## Reporting issues

Use the repository issue templates. Do not attach API keys, IMDb exports, screenshots containing personal ratings, or database dumps. For a security issue, follow [SECURITY.md](SECURITY.md).

## Licensing and engineering scope

Original contributions are MIT-licensed. Preserve applicable prior Apache-2.0 and third-party notices; see [licensing history](docs/LICENSING.md). Read [AGENTS.md](AGENTS.md) and the [roadmap](docs/ROADMAP.md). Experimental narrative or ranking changes require evidence gates and reversible rollout, not a generic quality claim.
