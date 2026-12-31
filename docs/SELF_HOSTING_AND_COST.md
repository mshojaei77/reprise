# Self-hosting, providers, and costs

Watchify's tracker, database, and recommendation service run on infrastructure you operate. There is no required managed database, paid AI endpoint, analytics vendor, or hosted application service. Operators supply hardware, storage, and electricity. The semantic model can be provisioned once and run locally on CPU; its weights are not part of this repository.

Provider integrations are optional. `REPRISE_OFFLINE_MODE=true` is the documented default. When external metadata is enabled, Watchify makes server-side requests only for features and local titles that need them. Personal ratings and viewing history are not sent to providers.

## Runtime and model

- **Web:** Node.js 24, Next.js, React, TypeScript, Drizzle ORM, and `pg`.
- **Database:** PostgreSQL with pgvector, stored in the Compose database volume.
- **Recommendation service:** FastAPI and Pydantic. The pinned Sentence Transformers MiniLM model runs locally; see [the model card](MODEL_CARD.md) for its revision and license.
- **Development:** Vitest, ESLint, TypeScript, pytest, HTTPX, and uv. Dependency versions are locked in `package-lock.json` and `recommender/uv.lock`.

No HF credentials or hosted inference endpoint are needed after local model provisioning. Docker Desktop is not required; Docker Engine with Compose is sufficient. Docker Desktop has its own commercial terms.

## Provider credentials and policy

The provider registry and Settings → Integrations are the runtime source of truth for configured status and current policy notes. Before enabling a provider, review its current terms; provider policies can change.

| Provider | Watchify use | Operator requirement and policy note |
|---|---|---|
| [TMDB](https://developer.themoviedb.org/docs/faq) | Primary movie, TV, people, and artwork metadata | Server-side `TMDB_API_KEY`. TMDB states its API is free for non-commercial use with attribution; commercial use needs a separate license. Watchify displays the required “not endorsed or certified” notice and approved logo in Settings → Integrations. |
| [OMDb](https://www.omdbapi.com/apikey.aspx) | Standard metadata, rating fields, and fallback poster URLs | Optional `OMDB_API_KEY`; the paid Poster API is not used. OMDb currently lists 1,000 free requests per day; Watchify's enrichment worker has a lower configurable daily cap. OMDb states its content is CC BY-NC 4.0. |
| [TVmaze](https://www.tvmaze.com/api) | TV metadata, episode images, and calendar data | Keyless public API. Watchify links back to TVmaze and uses a paced refresh policy. TVmaze describes its data under attribution and ShareAlike terms. |
| [Fanart.tv](https://fanart.tv/get-an-api-key/) | Optional alternate posters, backgrounds, and logos | Optional project key; image copyrights remain with their original holders. Watchify does not bulk-download the Fanart catalog and preserves contributor copyright metadata where supplied. |
| [Trakt](https://developer.trakt.tv/docs/api-use-policy) | Related-title discovery for titles in the local profile | Optional `TRAKT_CLIENT_ID`. No OAuth, external writes, bulk harvesting, or catalog mirror is used. Cache only the related responses needed by Watchify features. |
| [Watchmode](https://api.watchmode.com/pricing) | Optional streaming availability and provider links | Optional `WATCHMODE_API_KEY`. The Developer plan is currently free for non-commercial use with attribution and lists 2,500 credits per month and up to three countries. Plan, credit, and caching terms can change; Watchify ignores Watchmode image URLs. |

MyAnimeList and Kitsu are not advertised as persisted metadata integrations while their applicable usage and retention terms remain unverified. Anime can still be imported or represented in the local catalog.

TMDB, OMDb, Fanart.tv, and other providers retain rights to their data and imagery. Watchify's MIT project license covers project-owned code (see [licensing history](LICENSING.md)), not third-party content or user-supplied artwork. See the [provider documentation](METADATA_PROVIDERS.md) for operational details and attribution links.

## Storage and telemetry

The Compose database volume, `data/assets`, and `data/models` are operator-controlled. The internal volume name `reprise-db` and `REPRISE_*` environment variables are retained for existing installations; changing the Compose project identity can create a different volume. Protect database dumps, account verifiers, and session hashes as private data.

The production web image disables Next.js telemetry. The recommender image disables Hugging Face telemetry and runs offline after model provisioning. Watchify has no third-party product analytics integration.
