import 'server-only';
import { cache } from 'react';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, desc, eq, gte, ilike, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { artworkSelections, interactionEvents, interactionState, media, mediaProviderMetadata } from '@/lib/db/schema';
import { activeProfile } from '@/lib/local-session';
import { artworkContentType, localArtworkDeliveryUrl } from '@/lib/media/artwork-source';
import { EMBEDDING_REVISION } from '@/lib/recommender-model';
import { isDisplayableCatalogTitle } from './catalog-title';
import { storyThemePatterns } from './story-themes';
import { UUID, validTitleIds } from './title-ids';

export { UUID } from './title-ids';

export type ArtworkAlternative = {
  posterUrl?: string | null; backdropUrl?: string | null; logoUrl?: string | null;
  originalUrl?: string | null; largePreviewUrl?: string | null; language?: string | null;
  likes?: number; copyright?: string | null; copyrightLink?: string | null;
};
export type ArtworkAlternatives = {
  omdbPosterUrl?: string | null;
  fanartPosterUrl?: string | null;
  fanartBackdropUrl?: string | null;
  fanartLogoUrl?: string | null;
  fanartPosterOptions?: ArtworkAlternative[];
  fanartBackdropOptions?: ArtworkAlternative[];
  fanartLogoOptions?: ArtworkAlternative[];
};
export type Title = typeof media.$inferSelect & { posterUrl?: string | null; backdropUrl?: string | null;
  providerPayload?: Record<string, unknown> | null } & ArtworkAlternatives;
export type State = typeof interactionState.$inferSelect;
export type Params = Record<string, string | string[] | undefined>;

export async function attachArtworkAlternatives<T extends { id: string }>(items: readonly T[]) {
  const ids = [...new Set(items.map(item => item.id))];
  const db = getDatabase();
  const metadata = db && ids.length ? await db.select({
    mediaId: mediaProviderMetadata.mediaId,
    provider: mediaProviderMetadata.provider,
    payload: mediaProviderMetadata.payload,
  }).from(mediaProviderMetadata).where(and(
    inArray(mediaProviderMetadata.mediaId, ids),
    inArray(mediaProviderMetadata.provider, ['omdb', 'fanart']),
  )) : [];
  const result = new Map<string, ArtworkAlternatives>();
  for (const row of metadata) {
    const payload = row.payload as Record<string, unknown>;
    const current = result.get(row.mediaId) ?? {};
    if (row.provider === 'omdb') current.omdbPosterUrl = typeof payload.posterUrl === 'string' ? payload.posterUrl : null;
    if (row.provider === 'fanart') {
      current.fanartPosterUrl = typeof payload.posterUrl === 'string' ? payload.posterUrl : null;
      current.fanartBackdropUrl = typeof payload.backdropUrl === 'string' ? payload.backdropUrl : null;
      current.fanartLogoUrl = typeof payload.logoUrl === 'string' ? payload.logoUrl : null;
      current.fanartPosterOptions = (Array.isArray(payload.posterOptions) ? payload.posterOptions : []) as ArtworkAlternative[];
      current.fanartBackdropOptions = (Array.isArray(payload.backdropOptions) ? payload.backdropOptions : []) as ArtworkAlternative[];
      current.fanartLogoOptions = (Array.isArray(payload.logoOptions) ? payload.logoOptions : []) as ArtworkAlternative[];
    }
    result.set(row.mediaId, current);
  }
  return items.map(item => ({ ...item, ...result.get(item.id) }));
}

export function param(params: Params, key: string, limit = 100) {
  const value = params[key];
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

export function pageNumber(params: Params) {
  const number = Number(param(params, 'page'));
  return Number.isInteger(number) && number > 0 && number <= 10000 ? number : 1;
}

const choices = cache(async (profileId:string) => {
  const db = getDatabase();
  const rows = db ? await db.select().from(artworkSelections).where(eq(artworkSelections.profileId,profileId)) : [];
  return new Map(rows.map(row=>[row.mediaId+':'+row.assetType,row.sourceUrl]));
});
const selectedArtworkForProfile = cache(async (profileId: string, mediaId: string, assetType: 'poster' | 'backdrop' | 'logo') => {
  const source = (await choices(profileId)).get(mediaId+':'+assetType);
  return source ? localArtworkDeliveryUrl(source,{mediaId,assetType,priority:0}) : null;
});

export async function artwork(id: string, backdrop = false) {
  if (!UUID.test(id)) return null;
  const profile = await activeProfile();
  const assetType = backdrop ? 'backdrop' : 'poster';
  if (profile) {
    const selected = await selectedArtworkForProfile(profile, id, assetType);
    if (selected) return selected;
  }
  const root = process.env.REPRISE_ASSET_DIR;
  if (!root) return null;
  const filename = `${id}${backdrop ? '-backdrop' : ''}.webp`;
  let file;
  try {
    file = await open(path.join(root, filename), 'r');
    const { size } = await file.stat();
    const maxBytes = Number(process.env.REPRISE_ARTWORK_MAX_BYTES) || 10 * 1024 * 1024;
    if (size <= 0 || size > maxBytes) return null;
    const header = Buffer.alloc(12);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    return artworkContentType(header.subarray(0, bytesRead)) === 'image/webp' ? `/api/assets/${filename}` : null;
  } catch {
    return null;
  } finally {
    await file?.close().catch(() => {});
  }
}

export async function logoArtwork(id: string) {
  if (!UUID.test(id)) return null;
  const profile = await activeProfile();
  return profile ? selectedArtworkForProfile(profile, id, 'logo') : null;
}

const titleSetCache = new Map<string, { expiresAt: number; value: Promise<Map<string, Title>> }>();
const titleSetCacheTtlMs = 30_000;

export async function titlesById(ids: string[]) {
  const validIds = validTitleIds(ids).sort();
  if (!validIds.length) return new Map<string, Title>();
  const key = validIds.join(',');
  const previous = titleSetCache.get(key);
  if (previous && previous.expiresAt > Date.now()) {
    titleSetCache.delete(key);
    titleSetCache.set(key, previous);
    return previous.value;
  }
  if (previous) titleSetCache.delete(key);
  const entry = { expiresAt: Date.now() + titleSetCacheTtlMs, value: loadTitlesById(validIds) };
  titleSetCache.set(key, entry);
  if (titleSetCache.size > 24) titleSetCache.delete(titleSetCache.keys().next().value!);
  void entry.value.catch(() => { if (titleSetCache.get(key) === entry) titleSetCache.delete(key); });
  return entry.value;
}

async function loadTitlesById(validIds: string[]) {
  const db = getDatabase();
  const items = db && validIds.length ? await db.select({
    title: media,
    posterUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
    backdropUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'backdropUrl'`,
    providerPayload: mediaProviderMetadata.payload,
    omdbPosterUrl: sql<string | null>`(SELECT omdb_meta.payload->>'posterUrl' FROM media_provider_metadata omdb_meta
      WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
  }).from(media).leftJoin(mediaProviderMetadata, and(
    eq(mediaProviderMetadata.mediaId, media.id),
    eq(mediaProviderMetadata.provider, 'tmdb'),
  )).where(inArray(media.id, validIds)) : [];
  const enriched = await attachArtworkAlternatives(items.map(({ title, posterUrl, backdropUrl, omdbPosterUrl, providerPayload }) =>
    ({ ...title, posterUrl, backdropUrl, omdbPosterUrl, providerPayload })));
  return new Map(enriched.map(title => [title.id, title]));
}

export function titleFilters(params: Params, query = '') {
  const conditions: SQL[] = [];
  const kind = param(params, 'kind');
  if (kind === 'movie' || kind === 'series') conditions.push(eq(media.kind, kind));
  if (kind === 'anime') conditions.push(sql`(
    lower(coalesce(${media.sourceType}, '')) LIKE '%anime%' OR
    (${media.language} = 'ja' AND 'Animation' = ANY(${media.genres}))
  )`);
  for (const [key, column] of [['genre', media.genres], ['theme', media.themes], ['mood', media.moods],
    ['director', media.directors], ['actor', media.actors]] as const) {
    const value = param(params, key);
    if (value) conditions.push(sql`${value} = ANY(${column})`);
  }
  const writer = param(params, 'writer', 120);
  if (writer) conditions.push(sql`EXISTS (
    SELECT 1 FROM media_provider_metadata provider_meta
    CROSS JOIN LATERAL jsonb_array_elements(CASE
      WHEN jsonb_typeof(provider_meta.payload->'crewCredits') = 'array' THEN provider_meta.payload->'crewCredits'
      ELSE '[]'::jsonb END) AS credit(value)
    WHERE provider_meta.media_id = ${media.id} AND provider_meta.provider = 'tmdb'
      AND lower(credit.value->>'name') = lower(${writer})
      AND coalesce(credit.value->>'job', '') ~* '(writer|screenplay|story)'
  )`);
  const studio = param(params, 'studio', 120);
  if (studio) conditions.push(sql`EXISTS (
    SELECT 1 FROM media_provider_metadata provider_meta
    CROSS JOIN LATERAL jsonb_array_elements(CASE
      WHEN jsonb_typeof(provider_meta.payload->'productionCompanies') = 'array' THEN provider_meta.payload->'productionCompanies'
      ELSE '[]'::jsonb END) AS company(value)
    WHERE provider_meta.media_id = ${media.id} AND provider_meta.provider = 'tmdb'
      AND lower(company.value->>'name') = lower(${studio})
  )`);
  const collection = param(params, 'collection', 80);
  if (collection) conditions.push(sql`EXISTS (
    SELECT 1 FROM media_provider_metadata provider_meta
    WHERE provider_meta.media_id = ${media.id} AND provider_meta.provider = 'tmdb'
      AND provider_meta.payload->'collection'->>'id' = ${collection}
  )`);
  const story = param(params, 'story');
  const storyTerms = storyThemePatterns(story);
  if (storyTerms.length) conditions.push(sql`EXISTS (
    SELECT 1 FROM unnest(coalesce(${media.themes}, ARRAY[]::text[])) AS feature(value)
    WHERE ${sql.join(storyTerms.map(term =>
      sql`lower(feature.value) LIKE ${`%${term.toLocaleLowerCase('en-US')}%`}`), sql` OR `)}
  )`);
  const language = param(params, 'language');
  if (language) conditions.push(eq(media.language, language));
  const year = param(params, 'year');
  if (/^\d{4}$/.test(year) && year !== '0000') conditions.push(sql`extract(year from ${media.releaseDate}) = ${Number(year)}`);
  const runtime = param(params, 'runtime');
  if (runtime === 'short') conditions.push(sql`${media.runtimeMinutes} <= 100`);
  if (runtime === 'long') conditions.push(sql`${media.runtimeMinutes} > 100`);
  if (query) {
    const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
    conditions.push(sql`(${ilike(media.title, pattern)} OR EXISTS (
      SELECT 1 FROM unnest(${media.genres} || ${media.directors} || ${media.actors} || ${media.themes} || ${media.moods}) AS name
      WHERE name ILIKE ${pattern}
    ))`);
  }
  return conditions;
}

export async function browseTitles(
  params: Params,
  query: string,
  vector: number[] | null = null,
  profile?: string,
) {
  const db = getDatabase();
  if (!db) return [];
  const page = pageNumber(params);
  const filters = [
    inArray(media.kind, ['movie', 'series']),
    sql`btrim(${media.title}) <> '' AND upper(btrim(${media.title})) <> 'NULL'`,
    !query && profile ? sql`NOT EXISTS (
      SELECT 1 FROM interaction_state s WHERE s.profile_id = ${profile} AND s.media_id = ${media.id}
        AND (s.rating IS NOT NULL OR s.watch_count > 0 OR s.watchlisted OR s.hidden OR s.not_interested
          OR s.viewing_status IS NOT NULL)
    )` : undefined,
    ...titleFilters(params, vector ? '' : query),
  ];
  const sort = param(params, 'sort');
  const ordering = sort === 'recent' ? sql`${media.releaseDate} DESC NULLS LAST` : asc(media.title);
  if (!vector) {
    const rows = await db.select({
      title: media,
      posterUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
      backdropUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'backdropUrl'`,
      omdbPosterUrl: sql<string | null>`(SELECT omdb_meta.payload->>'posterUrl' FROM media_provider_metadata omdb_meta
        WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
    }).from(media).leftJoin(mediaProviderMetadata, and(
      eq(mediaProviderMetadata.mediaId, media.id),
      eq(mediaProviderMetadata.provider, 'tmdb'),
    )).where(and(...filters)).orderBy(ordering, media.id).limit(25).offset((page - 1) * 24);
    const mapped = rows.map(({ title, posterUrl, backdropUrl, omdbPosterUrl }) => ({
      title: { ...title, posterUrl, backdropUrl, omdbPosterUrl },
      score: null,
    }));
    const enriched = await attachArtworkAlternatives(mapped.map(row => row.title));
    const enrichedById = new Map(enriched.map(title => [title.id, title]));
    return mapped.map(row => ({ ...row, title: enrichedById.get(row.title.id) ?? row.title }));
  }
  const distance = sql`e.embedding <=> ${JSON.stringify(vector)}::vector`;
  const rows = await db.select({
    title: media,
    score: sql<number>`1 - (${distance})`,
    posterUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
    backdropUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'backdropUrl'`,
    omdbPosterUrl: sql<string | null>`(SELECT omdb_meta.payload->>'posterUrl' FROM media_provider_metadata omdb_meta
      WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
  }).from(media).innerJoin(sql`media_embeddings e`, sql`e.media_id = ${media.id}
      AND e.model_revision = ${EMBEDDING_REVISION}
      AND e.source_text = left(concat_ws(E'\\n', ${media.title}, nullif(${media.overview}, '')), 4000)`)
    .leftJoin(mediaProviderMetadata, and(
      eq(mediaProviderMetadata.mediaId, media.id),
      eq(mediaProviderMetadata.provider, 'tmdb'),
    )).where(and(...filters)).orderBy(sort === 'recent' ? ordering : distance, media.id)
    .limit(25).offset((page - 1) * 24);
  const mapped = rows.map(({ title, score, posterUrl, backdropUrl, omdbPosterUrl }) => ({
    title: { ...title, posterUrl, backdropUrl, omdbPosterUrl },
    score,
  }));
  const enriched = await attachArtworkAlternatives(mapped.map(row => row.title));
  const enrichedById = new Map(enriched.map(title => [title.id, title]));
  return mapped.map(row => ({ ...row, title: enrichedById.get(row.title.id) ?? row.title }));
}

export async function catalogFacets() {
  const db = getDatabase();
  if (!db) return { genres: [], languages: [], themes: [], moods: [] };
  const { rows: [row] } = await db.execute<{ genres: string[]; languages: string[]; themes: string[]; moods: string[] }>(sql`
    SELECT ARRAY(SELECT DISTINCT value FROM media CROSS JOIN LATERAL unnest(genres) value ORDER BY value LIMIT 100) genres,
           ARRAY(SELECT DISTINCT language FROM media WHERE language IS NOT NULL ORDER BY language LIMIT 100) languages,
           ARRAY(SELECT DISTINCT value FROM media CROSS JOIN LATERAL unnest(themes) value ORDER BY value LIMIT 100) themes,
           ARRAY(SELECT DISTINCT value FROM media CROSS JOIN LATERAL unnest(moods) value ORDER BY value LIMIT 100) moods
  `);
  return row;
}

export async function hiddenGems(profile?: string) {
  const db = getDatabase();
  if (!db) return [];
  const rows = await db.select({
    title: media,
    posterUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
    backdropUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'backdropUrl'`,
    omdbPosterUrl: sql<string | null>`(SELECT omdb_meta.payload->>'posterUrl' FROM media_provider_metadata omdb_meta
      WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
  }).from(media).leftJoin(mediaProviderMetadata, and(
    eq(mediaProviderMetadata.mediaId, media.id),
    eq(mediaProviderMetadata.provider, 'tmdb'),
  )).where(and(
    inArray(media.kind, ['movie', 'series']), gte(media.communityRating, 7.5),
    sql`btrim(${media.title}) <> '' AND upper(btrim(${media.title})) <> 'NULL'`,
    gte(media.communityVotes, 25), lte(media.communityVotes, 500),
      profile ? sql`NOT EXISTS (SELECT 1 FROM interaction_state s WHERE s.profile_id = ${profile}
        AND s.media_id = ${media.id} AND (s.rating IS NOT NULL OR s.watch_count > 0
          OR s.watchlisted OR s.hidden OR s.not_interested OR s.viewing_status IS NOT NULL))` : undefined,
  )).orderBy(desc(media.communityRating), desc(media.communityVotes), media.id).limit(6);
  const mapped = rows.map(({ title, posterUrl, backdropUrl, omdbPosterUrl }) => ({ ...title, posterUrl, backdropUrl, omdbPosterUrl }));
  const enriched = await attachArtworkAlternatives(mapped);
  return enriched.filter(title => isDisplayableCatalogTitle(title.title));
}

export const viewingKinds = ['watch_completed', 'rewatch_completed', 'episode_completed'] as const;
export const effectiveEvent = sql`NOT EXISTS (
  SELECT 1 FROM interaction_events undo WHERE undo.reverts_event_id = ${interactionEvents.id}
)`;

export async function activity(profile: string | undefined, limit: number, params?: Params) {
  const db = getDatabase();
  if (!db || !profile) return [];
  const year = params && param(params, 'viewYear');
  const filters = params ? titleFilters(params, param(params, 'q')) : [];
  return db.select({ event: interactionEvents, title: media }).from(interactionEvents)
    .innerJoin(media, eq(interactionEvents.mediaId, media.id))
    .where(and(eq(interactionEvents.profileId, profile), effectiveEvent,
      params && param(params, 'scope') !== 'activity' ? inArray(interactionEvents.kind, [...viewingKinds]) : inArray(interactionEvents.kind,
        [...viewingKinds, 'watch_date_unknown', 'favorite_added', 'rating_submitted', 'rating_updated', 'watchlist_added']),
      year && /^[1-9]\d{3}$/.test(year) ? sql`extract(year from ${interactionEvents.occurredAt} AT TIME ZONE 'UTC') = ${Number(year)}` : undefined,
      ...filters))
    .orderBy(desc(interactionEvents.occurredAt), desc(interactionEvents.sequence))
    .limit(limit).offset(params ? (pageNumber(params) - 1) * (limit - 1) : 0);
}

export async function rewatchNotes(profile?: string) {
  const db = getDatabase();
  if (!db || !profile) return [];
  return db.select({ event: interactionEvents, title: media }).from(interactionEvents)
    .innerJoin(media, eq(interactionEvents.mediaId, media.id)).where(and(
      eq(interactionEvents.profileId, profile), effectiveEvent, eq(interactionEvents.kind, 'rewatch_completed'),
      sql`nullif(${interactionEvents.context}->>'note', '') IS NOT NULL`,
    )).orderBy(desc(interactionEvents.occurredAt), desc(interactionEvents.sequence)).limit(4);
}
