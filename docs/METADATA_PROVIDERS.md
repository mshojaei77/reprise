# Metadata and availability providers

Watchify keeps a local catalog and calls configured providers from server-side code. It does not expose API credentials to browsers, send personal ratings or viewing history to providers, or build a provider catalog mirror. Default offline mode blocks external requests.

## TMDB

TMDB is the primary source for movie, TV, people, and credit metadata. Image requests use supported poster, backdrop, and portrait sizes. Watchify caches only artwork referenced by local media and applies a bounded refresh policy; it does not redistribute provider datasets.

The operator supplies `TMDB_API_KEY` and must follow TMDB's current API terms. TMDB states that non-commercial use is free with attribution, while commercial use requires a separate license. The Settings → Integrations page includes an approved TMDB logo and the required notice: “This product uses the TMDB API but is not endorsed or certified by TMDB.” [TMDB FAQ](https://developer.themoviedb.org/docs/faq)

## OMDb

Watchify uses the standard metadata endpoint by IMDb ID for eligible local titles and reads its `Poster` field as a possible fallback. It does not use the paid dedicated Poster API. Responses are deduplicated and the optional worker is capped below the currently listed 1,000-request daily free limit. OMDb states its content is CC BY-NC 4.0; attribution and non-commercial terms remain applicable. [OMDb API key plans](https://www.omdbapi.com/apikey.aspx)

## TVmaze

TVmaze provides TV show details, episode images, and calendar data. Public API endpoints are keyless. Watchify links back to TVmaze and paces requests below the documented public limit. TVmaze asks users of its data to provide attribution and comply with ShareAlike terms. [TVmaze API](https://www.tvmaze.com/api)

## Fanart.tv

Fanart.tv is an optional source for alternate posters, backgrounds, and logos. Set `FANART_TV_API_KEY` on the server. `FANART_TV_PERSONAL_API_KEY` is optional. The API key is not a license for the uploaded images; each image remains subject to its contributor's rights. Watchify requests only mapped local identities, uses preview-sized art where available, and retains per-image copyright metadata where supplied. [Fanart.tv API key and usage rules](https://fanart.tv/get-an-api-key/)

## Trakt

Trakt provides related-title discovery for locally rated or favorited titles. `TRAKT_CLIENT_ID` is server-side. The feature makes bounded public GET requests, does not request image expansions, does not write to Trakt accounts, and does not bulk-harvest or mirror the Trakt catalog. [Trakt API use policy](https://developer.trakt.tv/docs/api-use-policy)

## Watchmode

Watchmode is an optional source for streaming availability and provider links. `WATCHMODE_API_KEY` is server-side. The integration uses non-image availability rows only, adds a Watchmode credit and link in the UI, and applies a bounded monthly request budget. The current Developer plan is free for non-commercial use with attribution and lists 2,500 monthly credits and up to three countries. Follow the terms for the actual plan on the account; do not assume future terms remain the same. [Watchmode plans](https://api.watchmode.com/pricing) · [Watchmode terms](https://api.watchmode.com/tc)

## Anime and other sources

Anime can be classified and tracked in the local catalog without a third-party anime key. MyAnimeList and Kitsu are not used to persist catalog data while their applicable cache, retention, and redistribution terms remain unverified. Jikan is marked unavailable in the provider registry. AniList data is not used as a backup or competing tracker.

## Configuration

Start with `REPRISE_OFFLINE_MODE=true`. Add only the provider keys for features you intend to use, then explicitly enable network enrichment for the relevant operator action. See [`.env.example`](../.env.example) and [self-hosting and costs](SELF_HOSTING_AND_COST.md). Never commit `.env` or paste a provider key into an issue.
