export type ProviderPolicyState = 'allowed' | 'allowed_with_attribution' | 'allowed_with_restrictions'
  | 'terms_unverified' | 'permission_required' | 'paid_access_required' | 'prohibited_for_intended_use' | 'unavailable';

export type ProviderCapability =
  | 'movie.metadata' | 'movie.poster' | 'movie.backdrop' | 'movie.logo' | 'movie.awards' | 'movie.external_ratings'
  | 'tv.metadata' | 'tv.poster' | 'tv.backdrop' | 'tv.logo' | 'tv.seasons' | 'tv.episodes' | 'tv.schedule'
  | 'anime.metadata' | 'anime.poster' | 'anime.banner' | 'anime.themes' | 'anime.demographics'
  | 'anime.characters' | 'anime.voiceActors' | 'anime.staff' | 'anime.studios' | 'anime.relations'
  | 'person.metadata' | 'person.portrait' | 'person.credits'
  | 'discovery.related' | 'discovery.trending' | 'streaming.availability' | 'knowledge.semantic_tags';

export type ProviderPolicy = {
  state: ProviderPolicyState;
  personalUse: 'allowed' | 'conditional' | 'unverified' | 'permission_required' | 'prohibited';
  commercialUse: 'allowed' | 'conditional' | 'permission_required' | 'paid_access_required' | 'unverified' | 'prohibited';
  attributionRequired: boolean;
  metadataCacheDays: number | null;
  artworkCacheDays: number | null;
  allowMetadataPersistence: boolean;
  allowArtworkRetrieval: boolean;
  allowArtworkCaching: boolean;
  localCatalogOnly: boolean;
  deleteWhenDisabled: boolean;
  bulkCollection: 'prohibited' | 'local_catalog_only' | 'permission_required';
  accountSync: 'not_supported' | 'user_authorization_required';
  capabilities: readonly ProviderCapability[];
  notes: string;
};

export const providerPolicies = {
  tmdb: {
    state: 'allowed_with_attribution', personalUse: 'conditional', commercialUse: 'permission_required',
    attributionRequired: true, metadataCacheDays: null, artworkCacheDays: 30, allowMetadataPersistence: true,
    allowArtworkRetrieval: true,
    allowArtworkCaching: true, localCatalogOnly: true, deleteWhenDisabled: false, bulkCollection: 'local_catalog_only',
    accountSync: 'not_supported', capabilities: ['movie.metadata', 'movie.poster', 'movie.backdrop', 'tv.metadata',
      'tv.poster', 'tv.backdrop', 'tv.seasons', 'tv.episodes', 'person.metadata', 'person.portrait', 'person.credits'],
    notes: 'Non-commercial use requires TMDB branding and attribution; do not mirror the catalog.',
  },
  omdb: {
    state: 'allowed_with_attribution', personalUse: 'conditional', commercialUse: 'permission_required',
    attributionRequired: true, metadataCacheDays: 30, artworkCacheDays: null, allowMetadataPersistence: true,
    allowArtworkRetrieval: true,
    allowArtworkCaching: true, localCatalogOnly: true, deleteWhenDisabled: false, bulkCollection: 'local_catalog_only',
    accountSync: 'not_supported', capabilities: ['movie.poster', 'movie.awards', 'movie.external_ratings', 'tv.poster'],
    notes: 'Use the standard metadata endpoint only and respect the configured daily quota.',
  },
  fanart: {
    state: 'allowed_with_attribution', personalUse: 'conditional', commercialUse: 'unverified',
    attributionRequired: true, metadataCacheDays: 7, artworkCacheDays: 7, allowMetadataPersistence: true,
    allowArtworkRetrieval: true,
    allowArtworkCaching: true, localCatalogOnly: true, deleteWhenDisabled: false, bulkCollection: 'local_catalog_only',
    accountSync: 'not_supported', capabilities: ['movie.poster', 'movie.backdrop', 'movie.logo', 'tv.poster', 'tv.backdrop', 'tv.logo'],
    notes: 'Retain each returned contributor copyright; project and optional personal keys have different freshness tiers.',
  },
  tvmaze: {
    state: 'allowed_with_attribution', personalUse: 'conditional', commercialUse: 'conditional',
    attributionRequired: true, metadataCacheDays: 1, artworkCacheDays: 30, allowMetadataPersistence: true,
    allowArtworkRetrieval: true,
    allowArtworkCaching: true, localCatalogOnly: true, deleteWhenDisabled: false, bulkCollection: 'local_catalog_only',
    accountSync: 'not_supported', capabilities: ['tv.metadata', 'tv.poster', 'tv.episodes', 'tv.schedule'],
    notes: 'Free public API is CC BY-SA with attribution and its published request limit.',
  },
  trakt: {
    state: 'allowed_with_restrictions', personalUse: 'conditional', commercialUse: 'allowed',
    attributionRequired: true, metadataCacheDays: 7, artworkCacheDays: null, allowMetadataPersistence: true,
    allowArtworkRetrieval: false,
    allowArtworkCaching: true, localCatalogOnly: true, deleteWhenDisabled: true, bulkCollection: 'local_catalog_only',
    accountSync: 'user_authorization_required', capabilities: ['discovery.related'],
    notes: 'Keep only results needed for enabled Watchify features; no catalog mirror or external account writes.',
  },
  watchmode: {
    state: 'allowed_with_attribution', personalUse: 'conditional', commercialUse: 'permission_required',
    attributionRequired: true, metadataCacheDays: 30, artworkCacheDays: null, allowMetadataPersistence: true,
    allowArtworkRetrieval: false,
    allowArtworkCaching: false, localCatalogOnly: true, deleteWhenDisabled: true, bulkCollection: 'local_catalog_only',
    accountSync: 'not_supported', capabilities: ['streaming.availability'],
    notes: 'Free plan is non-commercial, 2,500 credits/month, up to three account-selected countries. Third-party images are not licensed.',
  },
  mal: {
    state: 'terms_unverified', personalUse: 'unverified', commercialUse: 'unverified',
    attributionRequired: true, metadataCacheDays: null, artworkCacheDays: null, allowMetadataPersistence: false,
    allowArtworkRetrieval: false,
    allowArtworkCaching: false, localCatalogOnly: true, deleteWhenDisabled: true, bulkCollection: 'local_catalog_only',
    accountSync: 'not_supported', capabilities: ['anime.metadata', 'anime.poster', 'anime.themes', 'anime.characters',
      'anime.studios', 'anime.relations'],
    notes: 'Credential is configured and API connectivity works, but persistence and image rights require terms review.',
  },
  kitsu: {
    state: 'terms_unverified', personalUse: 'unverified', commercialUse: 'unverified',
    attributionRequired: true, metadataCacheDays: null, artworkCacheDays: null, allowMetadataPersistence: false,
    allowArtworkRetrieval: false,
    allowArtworkCaching: false, localCatalogOnly: true, deleteWhenDisabled: true, bulkCollection: 'local_catalog_only',
    accountSync: 'not_supported', capabilities: ['anime.metadata', 'anime.poster', 'anime.relations'],
    notes: 'Public API documentation exists; data and image retention for this product are not verified.',
  },
  jikan: {
    state: 'unavailable', personalUse: 'unverified', commercialUse: 'unverified',
    attributionRequired: true, metadataCacheDays: null, artworkCacheDays: null, allowMetadataPersistence: false,
    allowArtworkRetrieval: false,
    allowArtworkCaching: false, localCatalogOnly: true, deleteWhenDisabled: true, bulkCollection: 'prohibited',
    accountSync: 'not_supported', capabilities: ['anime.metadata'],
    notes: 'Public Jikan API was discontinued October 1, 2026; no public adapter or self-hosted bypass is used.',
  },
  anilist: {
    state: 'prohibited_for_intended_use', personalUse: 'prohibited', commercialUse: 'prohibited',
    attributionRequired: true, metadataCacheDays: null, artworkCacheDays: null, allowMetadataPersistence: false,
    allowArtworkRetrieval: false,
    allowArtworkCaching: false, localCatalogOnly: true, deleteWhenDisabled: true, bulkCollection: 'prohibited',
    accountSync: 'not_supported', capabilities: ['anime.metadata', 'anime.poster', 'anime.themes', 'anime.relations'],
    notes: 'Terms prohibit use in competing anime list/tracker products and as backup or data storage.',
  },
  wikimedia: {
    state: 'permission_required', personalUse: 'conditional', commercialUse: 'conditional',
    attributionRequired: true, metadataCacheDays: null, artworkCacheDays: null, allowMetadataPersistence: false,
    allowArtworkRetrieval: false,
    allowArtworkCaching: false, localCatalogOnly: true, deleteWhenDisabled: true, bulkCollection: 'local_catalog_only',
    accountSync: 'not_supported', capabilities: ['person.portrait', 'person.metadata'],
    notes: 'Do not cache/display an image until its individual license, creator, and attribution are recorded.',
  },
  'movielens-tag-genome': {
    state: 'permission_required', personalUse: 'permission_required', commercialUse: 'permission_required',
    attributionRequired: true, metadataCacheDays: null, artworkCacheDays: null, allowMetadataPersistence: false,
    allowArtworkRetrieval: false,
    allowArtworkCaching: false, localCatalogOnly: true, deleteWhenDisabled: true, bulkCollection: 'permission_required',
    accountSync: 'not_supported', capabilities: ['knowledge.semantic_tags'],
    notes: 'Dataset license restricts use to research and bars redistribution; obtain permission before Watchify integration.',
  },
} as const satisfies Record<string, ProviderPolicy>;

export type ProviderId = keyof typeof providerPolicies;

export function providerCanPersistMetadata(provider: string) {
  return Boolean(providerPolicies[provider as ProviderId]?.allowMetadataPersistence);
}

export function providerCanCacheArtwork(provider: string) {
  return Boolean(providerPolicies[provider as ProviderId]?.allowArtworkCaching);
}

export function providerArtworkAccess(provider: string, persistentCacheAllowed = true) {
  const policy = providerPolicies[provider as ProviderId];
  const canUseCache = Boolean(policy?.allowArtworkCaching && persistentCacheAllowed);
  return {
    canRetrieve: policy?.allowArtworkRetrieval ?? false,
    canUseCache,
    canPersist: canUseCache,
  };
}

export function providerMetadataTtlDays(provider: string) {
  return providerPolicies[provider as ProviderId]?.metadataCacheDays ?? null;
}
