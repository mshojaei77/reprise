# Data, artwork, and model attribution

## TMDB

The optional TMDB integration uses TMDB metadata and artwork. Watchify displays the approved TMDB logo and the required notice in Settings → Integrations: “This product uses the TMDB API but is not endorsed or certified by TMDB.” TMDB states that its API is free for non-commercial use with attribution; commercial use requires a separate license. See the [TMDB API FAQ](https://developer.themoviedb.org/docs/faq) and [official logos and attribution](https://www.themoviedb.org/about/logos-attribution).

## Other providers

- **OMDb:** its source states the content is CC BY-NC 4.0. Watchify uses the standard metadata endpoint and does not use the paid dedicated Poster API. See [OMDb](https://www.omdbapi.com/apikey.aspx).
- **TVmaze:** TV and calendar data are linked back to TVmaze and remain subject to its attribution and ShareAlike terms. See the [TVmaze API](https://www.tvmaze.com/api).
- **Fanart.tv:** returned artwork remains the property of its individual rights holders. API access does not grant a license to the image. See [Fanart.tv's API usage rules](https://fanart.tv/get-an-api-key/).
- **Trakt:** related-title requests are limited to local titles needed by the feature; Watchify does not bulk-harvest or mirror Trakt data. See the [Trakt API use policy](https://developer.trakt.tv/docs/api-use-policy).
- **Watchmode:** optional availability data requires the operator to follow the selected plan's credit, caching, and attribution rules. See [pricing](https://api.watchmode.com/pricing) and [terms](https://api.watchmode.com/tc).

Provider keys are optional server-side configuration. Provider responses and cached artwork are not included in the repository.

## Model, icons, and decorative art

- The pinned `sentence-transformers/all-MiniLM-L6-v2` model is Apache-2.0; see [the model card](MODEL_CARD.md) for the revision and provisioning details.
- Watchify uses Feather icons through the MIT-licensed React Icons package; individual icon sets retain their own licenses.
- The default lunar background uses NASA/JPL image PIA00302. The [deployment runbook](../deploy/README.md) links to its source.
- The three synthetic demo posters are original generated assets. They do not depict existing movies or people.

## Project license

Project-owned code adopts MIT; the previous Apache-2.0 license and third-party obligations are retained as applicable. See [licensing history](LICENSING.md). This change does not relicense provider data, models or artwork.
