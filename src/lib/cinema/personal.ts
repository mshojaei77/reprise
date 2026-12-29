import 'server-only';
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import {
  collectionItems, collections, interactionEvents, interactionState, media, mediaProviderMetadata,
  personalHistoryConfirmationBatchItems, personalHistoryConfirmationBatches, personalHistoryImportDecisions,
  personalHistoryImports, personalRatingImports, localAccounts, profiles, tastePreferences,
} from '@/lib/db/schema';
import { usableFeature } from './rating-analysis';
import { effectiveEvent, pageNumber, param, titleFilters, viewingKinds, type Params } from './catalog';

export const libraryTabs = {
  all: 'All', watched: 'Watched', favorites: 'Favorites', watchlist: 'Watchlist', rated: 'Rated', rewatched: 'Rewatched',
} as const;
export type LibraryTab = keyof typeof libraryTabs;

const activeState = sql`(${interactionState.watchCount} > 0 OR ${interactionState.favorite} OR ${interactionState.liked}
  OR ${interactionState.watchlisted} OR ${interactionState.rating} IS NOT NULL OR ${interactionState.wantsToRewatch}
  OR ${interactionState.wouldRecommend} OR ${interactionState.viewingStatus} IS NOT NULL)`;
const tabs = {
  all: activeState, watched: sql`${interactionState.watchCount} > 0`, favorites: eq(interactionState.favorite, true),
  watchlist: eq(interactionState.watchlisted, true), rated: isNotNull(interactionState.rating),
  rewatched: sql`${interactionState.rewatchCount} > 0`,
};

export async function collectionList(profile?: string) {
  const db = getDatabase();
  return db && profile ? db.select({
    id: collections.id, name: collections.name, count: sql<number>`count(${collectionItems.mediaId})::int`,
    collectionType: collections.collectionType, pinned: collections.pinned,
    cover: sql<string | null>`(array_agg(${collectionItems.mediaId} ORDER BY ${collectionItems.position}))[1]`,
  }).from(collections).leftJoin(collectionItems, eq(collections.id, collectionItems.collectionId))
    .where(and(eq(collections.profileId, profile), eq(collections.archived, false), or(
      eq(collections.collectionType, 'manual'), eq(collections.collectionType, 'smart'),
      and(eq(collections.collectionType, 'mix'), eq(collections.pinned, true)),
    ))).groupBy(collections.id)
    .orderBy(desc(collections.pinned), asc(collections.name), collections.id) : [];
}

export async function historyImport(profile: string | undefined, params: Params, deck = false) {
  const db = getDatabase();
  const provider = 'imdb';
  if (!db || !profile) return null;
  const query = param(params, 'q');
  const requestedPage = pageNumber(params);
  const profileProvider = and(
    eq(personalRatingImports.profileId, profile),
    eq(personalRatingImports.provider, provider),
  );
  const search = query ? or(
    ilike(media.title, `%${query}%`),
    ilike(personalRatingImports.externalId, `%${query}%`),
  ) : undefined;
  const decisionJoin = and(
    eq(personalHistoryImportDecisions.profileId, personalRatingImports.profileId),
    eq(personalHistoryImportDecisions.provider, personalRatingImports.provider),
    eq(personalHistoryImportDecisions.externalId, personalRatingImports.externalId),
  );
  const [summaryRows, [totalRows], [settings], batches] = await Promise.all([
    db.select({
      total: sql<number>`count(*)::int`,
      matched: sql<number>`count(*) FILTER (WHERE ${personalRatingImports.mediaId} IS NOT NULL)::int`,
      confirmed: sql<number>`count(*) FILTER (WHERE ${personalHistoryImportDecisions.decision} = 'confirmed_unknown_dates')::int`,
      excluded: sql<number>`count(*) FILTER (WHERE ${personalHistoryImportDecisions.decision} = 'excluded')::int`,
      reviewing: sql<number>`count(*) FILTER (WHERE ${personalRatingImports.mediaId} IS NOT NULL
        AND coalesce(${personalHistoryImportDecisions.decision}, 'reviewing') = 'reviewing')::int`,
    }).from(personalRatingImports).leftJoin(personalHistoryImportDecisions, decisionJoin)
      .where(profileProvider),
    db.select({ count: sql<number>`count(*)::int` }).from(personalRatingImports)
      .leftJoin(media, eq(personalRatingImports.mediaId, media.id))
      .where(and(profileProvider, search)),
    db.select().from(personalHistoryImports).where(and(
      eq(personalHistoryImports.profileId, profile),
      eq(personalHistoryImports.provider, provider),
    )).limit(1),
    db.select({
      id: personalHistoryConfirmationBatches.id,
      createdAt: personalHistoryConfirmationBatches.createdAt,
      count: sql<number>`count(${personalHistoryConfirmationBatchItems.externalId})::int`,
    }).from(personalHistoryConfirmationBatches)
      .leftJoin(personalHistoryConfirmationBatchItems,
        eq(personalHistoryConfirmationBatchItems.batchId, personalHistoryConfirmationBatches.id))
      .where(and(
        eq(personalHistoryConfirmationBatches.profileId, profile),
        eq(personalHistoryConfirmationBatches.provider, provider),
        eq(personalHistoryConfirmationBatches.status, 'active'),
      ))
      .groupBy(personalHistoryConfirmationBatches.id)
      .orderBy(desc(personalHistoryConfirmationBatches.createdAt)),
  ]);
  const [summary] = summaryRows;
  const count = totalRows?.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(count / 24));
  const page = Math.min(requestedPage, pageCount);
  const imported = await db.select({
    externalId: personalRatingImports.externalId,
    mediaId: personalRatingImports.mediaId,
    rating: personalRatingImports.personalRating,
    ratedAt: personalRatingImports.ratedAt,
    status: personalRatingImports.status,
    title: media.title,
    sourceTitle: sql<string | null>`${personalRatingImports.sourceRow}->>'Title'`,
    decision: personalHistoryImportDecisions.decision,
  }).from(personalRatingImports)
    .leftJoin(media, eq(personalRatingImports.mediaId, media.id))
    .leftJoin(personalHistoryImportDecisions, decisionJoin)
    .where(and(profileProvider, search, deck ? sql`${personalRatingImports.mediaId} IS NOT NULL
      AND coalesce(${personalHistoryImportDecisions.decision}, 'reviewing') = 'reviewing'
      AND NOT EXISTS (SELECT 1 FROM interaction_state s WHERE s.profile_id = ${profile}
        AND s.media_id = ${personalRatingImports.mediaId} AND s.watch_count > 0)` : undefined))
    .orderBy(desc(personalRatingImports.ratedAt), asc(media.title), personalRatingImports.externalId)
    .limit(24).offset((page - 1) * 24);
  return {
    provider,
    decision: settings?.decision ?? 'reviewing',
    summary: summary ?? { total: 0, matched: 0, confirmed: 0, excluded: 0, reviewing: 0 },
    rows: imported.map(item => ({
      externalId: item.externalId,
      mediaId: item.mediaId,
      rating: item.rating,
      ratedAt: item.ratedAt,
      title: item.title ?? item.sourceTitle ?? item.externalId,
      status: item.status,
      decision: item.decision ?? 'reviewing',
    })),
    batches,
    page,
    pageCount,
    query,
    hasImports: summary !== undefined && summary.total > 0,
  };
}

export async function library(profile: string | undefined, tab: LibraryTab, params: Params) {
  const db = getDatabase();
  if (!db || !profile) return { rows: [], counts: null };
  const added = sql`(SELECT min(${interactionEvents.occurredAt}) FROM interaction_events WHERE
    ${interactionEvents.profileId} = ${profile} AND ${interactionEvents.mediaId} = ${media.id}
    AND ${interactionEvents.kind} NOT IN ('interaction_reverted', 'recommendation_impression', 'recommendation_opened')
    AND ${effectiveEvent})`;
  const sort = param(params, 'sort');
  const year = param(params, 'added');
  const rating = param(params, 'rating');
  const [rows, [counts]] = await Promise.all([
    db.select({
      title: media,
      state: interactionState,
      posterUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
      backdropUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'backdropUrl'`,
      omdbPosterUrl: sql<string | null>`(SELECT omdb_meta.payload->>'posterUrl' FROM media_provider_metadata omdb_meta
        WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
      fanartPosterUrl: sql<string | null>`(SELECT fan_meta.payload->>'posterUrl' FROM media_provider_metadata fan_meta
        WHERE fan_meta.media_id = ${media.id} AND fan_meta.provider = 'fanart' LIMIT 1)`,
      fanartBackdropUrl: sql<string | null>`(SELECT fan_meta.payload->>'backdropUrl' FROM media_provider_metadata fan_meta
        WHERE fan_meta.media_id = ${media.id} AND fan_meta.provider = 'fanart' LIMIT 1)`,
    }).from(interactionState).innerJoin(media, eq(interactionState.mediaId, media.id))
      .leftJoin(mediaProviderMetadata, and(
        eq(mediaProviderMetadata.mediaId, media.id),
        eq(mediaProviderMetadata.provider, 'tmdb'),
      ))
      .where(and(eq(interactionState.profileId, profile), tabs[tab], ...titleFilters(params, param(params, 'q')),
        /^[1-9]\d{3}$/.test(year) ? sql`extract(year from ${added} AT TIME ZONE 'UTC') = ${Number(year)}` : undefined,
        /^(?:[1-9]|10)$/.test(rating) ? gte(interactionState.rating, Number(rating)) : undefined))
       .orderBy(sort === 'title' ? asc(media.title)
         : sort === 'rating' ? sql`${interactionState.rating} DESC NULLS LAST`
         : sort === 'low' ? sql`${interactionState.rating} ASC NULLS LAST`
         : sort === 'watched' ? sql`${interactionState.lastWatchedAt} DESC NULLS LAST`
         : sort === 'released' ? sql`${media.releaseDate} DESC NULLS LAST`
         : sort === 'added' ? sql`${added} DESC NULLS LAST`
         : sql`coalesce(${interactionState.ratedAt}, ${interactionState.lastWatchedAt}) DESC NULLS LAST`, media.id)
      .limit(25).offset((pageNumber(params) - 1) * 24)
       .then(items => items.map(({ title, state, posterUrl, backdropUrl, omdbPosterUrl, fanartPosterUrl, fanartBackdropUrl }) => ({
         title: { ...title, posterUrl, backdropUrl, omdbPosterUrl, fanartPosterUrl, fanartBackdropUrl }, state,
      }))),
    db.select({
      all: sql<number>`count(*) FILTER (WHERE ${tabs.all})::int`,
      watched: sql<number>`count(*) FILTER (WHERE ${tabs.watched})::int`,
      favorites: sql<number>`count(*) FILTER (WHERE ${tabs.favorites})::int`,
      watchlist: sql<number>`count(*) FILTER (WHERE ${tabs.watchlist})::int`,
      rated: sql<number>`count(*) FILTER (WHERE ${tabs.rated})::int`,
      rewatched: sql<number>`count(*) FILTER (WHERE ${tabs.rewatched})::int`,
      average: sql<number | null>`round(avg(${interactionState.rating})::numeric, 1)::float`,
      high: sql<number>`count(*) FILTER (WHERE ${interactionState.rating} >= 8)::int`,
    }).from(interactionState).where(eq(interactionState.profileId, profile)),
  ]);
  return { rows, counts };
}

export async function signals(profile?: string) {
  const db = getDatabase();
  if (!db || !profile) return [];
  return db.select({
    id: media.id, title: media.title, kind: media.kind, releaseDate: media.releaseDate, releaseYear: media.releaseYear,
    runtimeMinutes: media.runtimeMinutes, sourceType: media.sourceType, language: media.language,
    parentId: media.parentId, parentKind: media.parentKind,
    parentSeriesId: sql<string | null>`CASE
      WHEN ${media.kind} = 'series' THEN ${media.id}
      WHEN ${media.kind} = 'season' THEN ${media.parentId}
      WHEN ${media.kind} = 'episode' AND ${media.parentKind} = 'series' THEN ${media.parentId}
      WHEN ${media.kind} = 'episode' AND ${media.parentKind} = 'season' THEN (
        SELECT season.parent_id FROM media season
        WHERE season.id = ${media.parentId} AND season.kind = 'season'
      )
      ELSE NULL
    END`,
    overview: media.overview,
    genres: media.genres, themes: media.themes, moods: media.moods, directors: media.directors, actors: media.actors,
    posterUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
    backdropUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'backdropUrl'`,
    omdbPosterUrl: sql<string | null>`(SELECT omdb_meta.payload->>'posterUrl' FROM media_provider_metadata omdb_meta
      WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
    fanartPosterUrl: sql<string | null>`(SELECT fan_meta.payload->>'posterUrl' FROM media_provider_metadata fan_meta
      WHERE fan_meta.media_id = ${media.id} AND fan_meta.provider = 'fanart' LIMIT 1)`,
    fanartBackdropUrl: sql<string | null>`(SELECT fan_meta.payload->>'backdropUrl' FROM media_provider_metadata fan_meta
      WHERE fan_meta.media_id = ${media.id} AND fan_meta.provider = 'fanart' LIMIT 1)`,
    providerPayload: mediaProviderMetadata.payload,
    omdbPayload: sql<Record<string, unknown> | null>`(SELECT omdb_meta.payload FROM media_provider_metadata omdb_meta
      WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
    tvmazePayload: sql<Record<string, unknown> | null>`(SELECT tv_meta.payload FROM media_provider_metadata tv_meta
      WHERE tv_meta.media_id = ${media.id} AND tv_meta.provider = 'tvmaze' LIMIT 1)`,
    state: interactionState,
  }).from(interactionState).innerJoin(media, eq(interactionState.mediaId, media.id))
    .leftJoin(mediaProviderMetadata, and(
      eq(mediaProviderMetadata.mediaId, media.id),
      eq(mediaProviderMetadata.provider, 'tmdb'),
    ))
    .where(eq(interactionState.profileId, profile));
}

export async function explicitPreferences(profile?: string) {
  const db = getDatabase();
  return db && profile ? db.select().from(tastePreferences)
    .where(eq(tastePreferences.profileId, profile))
    .orderBy(tastePreferences.dimension, tastePreferences.value) : [];
}

export async function tastePreferencesReviewed(profile?: string) {
  const db = getDatabase();
  if (!db || !profile) return false;
  const [record] = await db.select({ reviewedAt: profiles.tastePreferencesReviewedAt })
    .from(profiles).where(eq(profiles.id, profile)).limit(1);
  return record?.reviewedAt !== null && record?.reviewedAt !== undefined;
}

export async function isPersonalAccount(profile?: string) {
  const db = getDatabase();
  if (!db || !profile) return false;
  const [account] = await db.select({ username: localAccounts.username }).from(localAccounts)
    .where(eq(localAccounts.profileId, profile)).limit(1);
  return account?.username === 'personal';
}

export function tally(values: string[], limit = 8): [string, number][] {
  const counts = new Map<string, number>();
  for (const value of values) {
    const feature = value.trim();
    if (!usableFeature(feature)) continue;
    counts.set(feature, (counts.get(feature) ?? 0) + 1);
  }
  return [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, limit);
}

export async function viewingTrends(profile?: string) {
  const db = getDatabase();
  if (!db || !profile) return { monthly: [], genres: [] };
  const month = sql<string>`to_char(${interactionEvents.occurredAt} AT TIME ZONE 'UTC', 'YYYY-MM')`;
  const conditions = and(eq(interactionEvents.profileId, profile), effectiveEvent,
    inArray(interactionEvents.kind, [...viewingKinds]),
    sql`${interactionEvents.occurredAt} >= date_trunc('month', now()) - interval '11 months'`);
  const [monthly, genres] = await Promise.all([
    db.select({ month, count: sql<number>`count(*)::int` }).from(interactionEvents).where(conditions)
      .groupBy(month).orderBy(month),
    db.select({ month, genre: sql<string>`tag.name`, count: sql<number>`count(*)::int` })
      .from(interactionEvents).innerJoin(media, eq(interactionEvents.mediaId, media.id))
      .innerJoin(sql`LATERAL unnest(${media.genres}) AS tag(name)`, sql`true`)
      .where(conditions).groupBy(month, sql`tag.name`).orderBy(month, desc(sql`count(*)`), sql`tag.name`),
  ]);
  return { monthly, genres };
}
