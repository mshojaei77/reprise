export type ProviderIntegrationState =
  | 'integrated'
  | 'credential_required'
  | 'policy_restricted'
  | 'terms_unverified'
  | 'unavailable'
  | 'not_integrated';

export type ProviderPolicyState =
  | 'allowed_with_attribution'
  | 'allowed_with_restrictions'
  | 'terms_unverified'
  | 'permission_required'
  | 'prohibited_for_intended_use';

export type ProviderDefinition = {
  id: string;
  name: string;
  state: ProviderIntegrationState;
  requiredEnv: string[];
  capabilities: string[];
  documentationUrl: string;
  termsUrl: string;
  policy: ProviderPolicyState;
  cachePolicy: string;
  attribution: string;
  verifiedAt?: string;
  policyDetails?: Record<string, string>;
};

export const providerRegistry: ProviderDefinition[] = [
  {
    id: 'tmdb', name: 'TMDB', state: 'integrated', requiredEnv: ['TMDB_API_KEY'],
    capabilities: ['Movies and TV metadata', 'People and credits', 'Primary posters and backdrops'],
    documentationUrl: 'https://developer.themoviedb.org/',
    termsUrl: 'https://developer.themoviedb.org/docs/faq',
    policy: 'terms_unverified',
    cachePolicy: 'Limited local-catalog image cache with a 30-day refresh; no catalog export or redistribution.',
    attribution: 'Non-commercial API use requires TMDB attribution.',
    verifiedAt: '2026-12-29',
    policyDetails: {
      authentication: 'Server-side TMDB_API_KEY.',
      personalUse: 'Non-commercial API use is allowed with required TMDB attribution.',
      commercialUse: 'Requires a separate commercial license.',
      metadataCache: 'Retention details were not verified.',
      artworkCache: 'Only assets referenced by the local catalog are cached; refresh after 30 days. The FAQ does not specify an image cache duration.',
      bulkCollection: 'Bounded background batches from existing local media only; no TMDB catalog mirror.',
      attribution: 'Use required TMDB branding and the not endorsed or certified notice.',
    },
  },
  {
    id: 'omdb', name: 'OMDb', state: 'integrated', requiredEnv: ['OMDB_API_KEY'],
    capabilities: ['Fallback posters', 'Awards text', 'IMDb rating and Metascore'],
    documentationUrl: 'https://www.omdbapi.com/', termsUrl: 'https://www.omdbapi.com/apikey.aspx',
    policy: 'allowed_with_attribution', cachePolicy: 'Standard metadata endpoint; local poster caching under CC BY-NC 4.0; 700 requests/day worker cap.',
    attribution: 'OMDb and contributors, CC BY-NC 4.0.',
    verifiedAt: '2026-12-29',
    policyDetails: {
      authentication: 'Server-side OMDB_API_KEY, standard metadata endpoint only.',
      personalUse: 'Non-commercial reuse with attribution under CC BY-NC 4.0.',
      commercialUse: 'Requires separate permission.',
      metadataCache: 'Reuse existing responses and deduplicate by IMDb ID.',
      artworkCache: 'Local cached Poster URLs; source and attribution retained.',
      rateLimits: 'Worker caps at 700 standard API calls per UTC day; paid Poster API is not used.',
    },
  },
  {
    id: 'tvmaze', name: 'TVmaze', state: 'integrated', requiredEnv: [],
    capabilities: ['TV series and episode details', 'Episode images', 'Airing calendar'],
    documentationUrl: 'https://www.tvmaze.com/api', termsUrl: 'https://www.tvmaze.com/api/plans',
    policy: 'allowed_with_attribution', cachePolicy: 'Refresh show and episode metadata hourly; respect public API throttling.',
    attribution: 'TVmaze data is CC BY-SA; link back to TVmaze.',
    verifiedAt: '2026-12-29',
    policyDetails: {
      authentication: 'Public endpoints are keyless.',
      personalUse: 'Allowed with link back to TVmaze.',
      commercialUse: 'Public API plan uses CC BY / CC BY-SA terms.',
      metadataCache: 'Refresh metadata every 60 minutes.',
      rateLimits: '20 calls per 10 seconds per IP; worker is paced below this.',
      redistribution: 'Derived data remains subject to ShareAlike.',
    },
  },
  {
    id: 'fanart', name: 'Fanart.tv', state: 'integrated', requiredEnv: ['FANART_TV_API_KEY'],
    capabilities: ['Alternative posters and backgrounds', 'Logos', 'Season artwork'],
    documentationUrl: 'https://api.fanart.tv/', termsUrl: 'https://fanart.tv/terms-and-conditions/',
    policy: 'allowed_with_attribution', cachePolicy: 'Use only returned images with contributor copyright attribution; use preview sizes for grids.',
    attribution: 'Keep per-image contributor copyright from Fanart.tv.',
    verifiedAt: '2026-12-29',
    policyDetails: {
      authentication: 'Server-side FANART_TV_API_KEY project key.',
      personalUse: 'Community artwork is offered for media-center and project use; original copyrights remain with owners.',
      metadataCache: 'Only query local catalog identities.',
      artworkCache: 'Preview-sized image cache; keep each returned contributor copyright.',
      refresh: 'Project key has a seven-day delay for new images.',
      rateLimits: 'Bounded single-provider concurrency; respect Retry-After.',
    },
  },
  {
    id: 'trakt', name: 'Trakt', state: 'integrated', requiredEnv: ['TRAKT_CLIENT_ID'],
    capabilities: ['Related-title recommendations based on locally rated or favorited titles'],
    documentationUrl: 'https://developer.trakt.tv/', termsUrl: 'https://developer.trakt.tv/docs/api-use-policy',
    policy: 'allowed_with_restrictions', cachePolicy: 'Cache only related-title responses for locally rated or favorited titles; no catalog mirror or external feed.',
    attribution: 'Related-title discovery is labeled as Trakt data; TMDB IDs match results to the local catalog.',
    verifiedAt: '2026-12-29',
    policyDetails: {
      authentication: 'Server-side client ID for public GET calls; no OAuth for this feature.',
      publicUse: 'Current API policy permits public discovery and related-title recommendations inside the app.',
      rateLimits: 'Requests are sequential and bounded; Retry-After is capped and honored on 429.',
      caching: 'Only related-title responses for locally rated or favorited titles are cached for seven days.',
      images: 'Image expansion is not requested; Trakt image URLs are not used or hotlinked.',
      redistribution: 'No bulk harvesting, catalog mirroring, or data feed for other services.',
      accountSync: 'No OAuth or external writes without explicit user authorization.',
    },
  },
  {
    id: 'mal', name: 'MyAnimeList', state: 'terms_unverified', requiredEnv: ['MAL_CLIENT_ID'],
    capabilities: ['Anime metadata and cover art', 'Themes, studios, relations'],
    documentationUrl: 'https://myanimelist.net/apiconfig/references/api/v2',
    termsUrl: 'https://myanimelist.net/apiconfig/references/api/v2',
    policy: 'terms_unverified', cachePolicy: 'Only query exact mapped IDs; cache policy and rate limits require current confirmation.',
    attribution: 'MyAnimeList API source attribution.',
    verifiedAt: '2026-12-29',
    policyDetails: {
      authentication: 'MAL_CLIENT_ID header; configured and validated.',
      dataUse: 'Official API access works; terms and retention were not available to verify.',
      cache: 'No persistent MAL metadata or images until terms are verified.',
      identity: 'Only exact mapped MAL IDs; no title-name scraping.',
      accountSync: 'No account OAuth.',
    },
  },
  {
    id: 'kitsu', name: 'Kitsu', state: 'terms_unverified', requiredEnv: [],
    capabilities: ['Anime search and covers'],
    documentationUrl: 'https://github.com/hummingbird-me/api-docs',
    termsUrl: 'https://kitsu.app/terms-of-service',
    policy: 'terms_unverified', cachePolicy: 'Existing legacy adapter has no active Reprise consumer; do not persist new data until policy review.',
    attribution: 'Unverified for Reprise use.',
  },
  {
    id: 'jikan', name: 'Jikan', state: 'unavailable', requiredEnv: [],
    capabilities: ['Anime metadata'],
    documentationUrl: 'https://docs.api.jikan.moe/', termsUrl: 'https://github.com/jikan-me/jikan-rest/issues/613',
    policy: 'terms_unverified', cachePolicy: 'Public API discontinuation was announced for October 2026; no adapter is active.',
    attribution: 'No integration.',
  },
  {
    id: 'anilist', name: 'AniList', state: 'policy_restricted', requiredEnv: [],
    capabilities: ['Anime themes and relationships'],
    documentationUrl: 'https://docs.anilist.co/', termsUrl: 'https://docs.anilist.co/guide/terms-of-use',
    policy: 'prohibited_for_intended_use', cachePolicy: 'Terms prohibit use as a competing tracker and backup or storage service.',
    attribution: 'Not activated.',
  },
  {
    id: 'wikimedia', name: 'Wikidata and Wikimedia Commons', state: 'terms_unverified', requiredEnv: [],
    capabilities: ['External identity mappings', 'Per-image person and historical artwork'],
    documentationUrl: 'https://www.wikidata.org/wiki/Wikidata:Data_access/en',
    termsUrl: 'https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia',
    policy: 'permission_required', cachePolicy: 'Only use artwork after each file license and attribution are recorded.',
    attribution: 'Per-file creator and license required.',
  },
  {
    id: 'movielens-tag-genome', name: 'MovieLens Tag Genome', state: 'policy_restricted', requiredEnv: [],
    capabilities: ['Semantic story-tag relevance'],
    documentationUrl: 'https://grouplens.org/datasets/movielens/tag-genome-2021/',
    termsUrl: 'https://files.grouplens.org/datasets/tag-genome/README.txt',
    policy: 'permission_required', cachePolicy: 'Research-only; redistribution prohibited and commercial use needs permission.',
    attribution: 'Permission required before import.',
  },
];

export function providerCredentialsConfigured(provider: ProviderDefinition): boolean {
  return provider.requiredEnv.every(name => Boolean(process.env[name]));
}
