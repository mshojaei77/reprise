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

The persistent `data/assets` mount serves owner-supplied WebP files and the bounded same-origin artwork cache. Normal browsing returns local hits immediately; it does not queue a full catalog mirror. A cache miss can retrieve a referenced image from an approved provider when offline mode and provider policy allow it. `ARTWORK_CACHE_MAX_MB` sets the cache limit. The Cinema DNA banner uses a color-graded [NASA/JPL lunar image, PIA00302](https://images.nasa.gov/details/PIA00302) as decorative artwork.

## IMDb rating import and sync

The signed-in Library page has an IMDb Sync view for reviewing and explicitly applying a local ratings import. A complete snapshot requires confirmation and is revalidated against current ratings and title identities before apply. Partial snapshots never infer deletions. Watchify never edits the user's IMDb account. No IMDb password or OAuth credential is used.

The guarded CLI below is available for operator workflows and full audit output. It requires the intended local account and database to exist. Do not target a personal database when testing. The importer validates the complete file before opening a database connection and never fabricates viewing events from rating dates.

First validate the file locally:

```powershell
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs validate data\exports\imdb_ratings_export.csv
```

Choose the snapshot mode explicitly. Preview first; copy its operation ID into the apply command:

```powershell
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs import --profile <username> --mode complete --preview data\exports\imdb_ratings_export.csv
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs import --profile <username> --mode complete --apply --operation-id <preview-operation-id> --confirm-complete data\exports\imdb_ratings_export.csv
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs status --profile <username>
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/import-imdb-ratings.mjs unresolved --profile <username>
```

`partial` snapshots add or update only listed titles; they never infer removals. A `complete` snapshot is authoritative for the IMDb ratings previously imported into that profile: listed ratings replace local edits, and omitted IMDb-sourced ratings are removed. A preview is bound to the exact file, mode, mirror option, and current rating/viewing revision; if relevant state changes, create a fresh preview. Reapplying an already-applied operation ID is idempotent.

Local-only ratings are preserved by default. To mirror the file exactly, preview with `--exact-mirror-local-only`, then apply with that same option plus both `--confirm-complete` and `--confirm-exact-mirror`. This explicitly removes ratings absent from the file, including ratings currently attributed to another provider. Without that option, a complete import only removes ratings in the same provider scope; an omission from IMDb does not delete a rating most recently supplied by Trakt or another provider.

The source-account scope is `default` per local profile; imported accounts are not inferred and no IMDb credentials are used. Use a separate local profile for a different IMDb account. Snapshots retain validated source rows and each applied rating change is recorded in the interaction ledger. Removing a current rating may clear `Watched`/`Finished` state to preserve the rating invariant, but does not erase viewing events or watch counts. Release dates with only a year or month stay at that precision in the retained source row; no day is invented. TV episodes may remain catalog records, but Watchify does not offer active episode-by-episode progress tracking.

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
docker compose -p watchify-offline-check -f compose.yaml -f deploy/compose.cleanroom.yaml up -d --build --wait
node deploy/offline-smoke.mjs watchify-offline-check http://127.0.0.1:49092
docker compose -p watchify-offline-check -f compose.yaml -f deploy/compose.cleanroom.yaml down
```

The overlay gives the test project its own database volume, artwork volume, and model directory under ignored `data/cleanroom-models/`. Provision the model into that directory before the smoke command if you want to test model-backed similarity. The suite checks blocked provider routes, the same-origin browser policy, import replay, local sign-in, profile-private tracking, model-backed pgvector results, favorite-based discovery, item-level hiding, rewatch ranking, and restart persistence. The model can also be verified separately with the container running under `--network none`.

## Upgrade and stop

After obtaining a reviewed source revision, rebuild with `docker compose up -d --build --wait`. Migrations run before Next.js. Stop with `docker compose down`; it preserves the database volume and bind-mounted assets.
