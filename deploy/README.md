# Local operations

Run these commands from the repository root with `.env` configured. Commands with `<` or `>` use a shell with binary-safe redirection (Bash, PowerShell 7.4+, or `cmd`).

```sh
docker compose up -d --build --wait
docker compose ps
docker compose logs -f web recommender
docker compose run --rm --no-deps migrate
docker compose run --rm --no-deps migrate node deploy/create-profile.mjs alice
```

Keep the generated password in a local password manager. The migration service only displays it once. Run behind owner-operated HTTPS and set `REPRISE_SECURE_COOKIES=true` before exposing the service beyond localhost. The application does not send telemetry.

## Import and index

```sh
docker compose run --rm --no-deps -T migrate node deploy/import-catalog.mjs json - < titles.json
docker compose run --rm --no-deps -T migrate node deploy/import-catalog.mjs imdb - < ratings.csv
docker compose run --rm --no-deps -T migrate node deploy/import-catalog.mjs letterboxd - < watched.csv
docker compose run --rm --no-deps -T migrate node deploy/import-catalog.mjs trakt - < collection.json
docker compose run --rm --no-deps migrate node deploy/index-catalog.mjs
```

`json` and `csv` share the columns `id`, `kind`, `title`, optional `overview`, `releaseDate` (`YYYY-MM-DD`), and `runtimeMinutes`. Seasons and episodes require `parentId` in the same source namespace and `ordinal`. Trakt accepts an array with `movie` or `show`, each containing `title` and `ids.trakt`. IMDb accepts movie/series export rows with `Const`, `Title`, `Title Type`, and optional `Release Date`. Letterboxd uses `Name` and `Letterboxd URI`. Unsupported rows fail the whole import. The importer does not follow URLs or infer dates, identity matches between providers, or watch events.

Local JSON/CSV imports also accept optional `language`, `genres`, `directors`, `actors`, `themes`, `moods`, `communityRating` (0–10), and `communityVotes` (nonnegative integer). Supply tag/credit lists as JSON arrays or `|`-delimited CSV cells. Use ratings and vote counts from the same authorized source. Missing metadata stays unset and does not contribute to analytics. Theme and mood labels are catalog metadata, not model-generated tags.

The asset mount serves owner-supplied WebP posters at `data/assets/<canonical-media-uuid>.webp` and wide backdrops at `data/assets/<canonical-media-uuid>-backdrop.webp`. No external poster is downloaded by the local catalog. The Taste Profile banner uses a color-graded [NASA/JPL lunar image, PIA00302](https://images.nasa.gov/details/PIA00302) as decorative artwork.

## Private IMDb ratings import

The personal IMDb export is separate from the shared catalog import above. It requires the intended local account and database to exist. Do not target a demo, preview, offline-smoke, or review database. The importer validates the complete IMDb export before opening a database connection, requires an explicit profile, and never creates viewing events or preference signals.

First validate the file locally:

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs validate data/exports/imdb_ratings_export.csv
```

Then run a database-backed dry run and review all conflicts before applying:

```sh
docker compose run --rm --no-deps -T migrate node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs import --profile <username> --dry-run - < data/exports/imdb_ratings_export.csv
docker compose run --rm --no-deps -T migrate node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs import --profile <username> --apply - < data/exports/imdb_ratings_export.csv
docker compose run --rm --no-deps migrate node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs status --profile <username>
docker compose run --rm --no-deps migrate node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs unresolved --profile <username>
```

The import key is the profile plus IMDb ID, so a byte-identical repeat is a no-op. A changed source row is reported as a conflict. Existing personal ratings are kept and recorded as `manual_rating_preserved`; IMDb ratings, rating dates, and original CSV row values remain separately attributable. Release dates with only a year or month stay at that precision in the retained source row; no day is invented. TV episodes remain episode records; `Short` and `Video` remain identifiable by their original source type.

## Resumable provider enrichment

Enrichment is opt-in. Compose keeps `REPRISE_OFFLINE_MODE=true` by default and passes provider keys only to server-side services. The one-off command uses TMDB lookup by IMDb ID and OMDb by IMDb ID, applies bounded concurrency and request pacing, caches provider outcomes, and retries transient errors after backoff. TMDB community ratings, IMDb ratings, and personal ratings remain separate. TMDB image URLs use `TMDB_IMAGE_BASE_URL` with supported poster/backdrop sizes.

```sh
docker compose run --rm --no-deps migrate node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/enrich-imdb-metadata.mjs --profile <username> --dry-run --limit 50
docker compose run --rm --no-deps -e REPRISE_OFFLINE_MODE=false migrate node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/enrich-imdb-metadata.mjs --profile <username> --apply --limit 50
```

Repeat `--apply` to resume the next due batch. Use `--retry-errors` only to retry provider errors before their scheduled backoff expires. No enrichment command was run against a personal profile as part of this implementation.

Settings offers a private JSON export of the signed-in profile’s archive, including its event ledger and collection order. A deleted diary entry is reverted in the event ledger and excluded from live counts; exported audit history still includes earlier events. This export does not contain passwords or session credentials. Catalog import is an operator command because it changes the catalog shared by all profiles.

## Backup and restore

```sh
docker compose exec -T db pg_dump -U reprise -Fc reprise > reprise.dump
docker compose exec -T db createdb -U reprise reprise_restore
docker compose exec -T db pg_restore -U reprise --exit-on-error --single-transaction -d reprise_restore < reprise.dump
```

Restore into a new database and verify it before switching over. Set `REPRISE_DB_NAME=reprise_restore` in `.env`, then run `docker compose up -d --wait` to point the web and migration services at the restored database. The commands do not overwrite the original database. Back up `data/assets/` separately. The revision-pinned model can be reprovisioned or backed up with `data/models/`. A full database dump includes local account verifiers and active session hashes; keep it private.

The reproducible model training and evaluation commands are in [Recommender evaluation](../docs/RECOMMENDER_EVALUATION.md).

## Offline acceptance

After provisioning the model, use a separate Compose project. This suite creates its own account and catalog rows and restarts the test services.

```sh
export REPRISE_PORT=49092
docker compose -p reprise-offline-check up -d --build --wait
node deploy/offline-smoke.mjs reprise-offline-check http://127.0.0.1:49092
docker compose -p reprise-offline-check down
```

The suite checks blocked provider routes, the same-origin browser policy, import replay, local sign-in, profile-private tracking, model-backed pgvector results, favorite-based discovery, item-level hiding, rewatch explanations, and restart persistence. The model was also verified separately with the container running under `--network none`.

## Upgrade and stop

After obtaining a reviewed source revision, rebuild with `docker compose up -d --build --wait`. Migrations run before Next.js. Stop with `docker compose down`; it preserves the database volume and bind-mounted assets.
