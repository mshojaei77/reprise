import 'server-only';
import { and, eq, gt, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import { cache } from 'react';
import { getDatabase } from '@/lib/db/connection';
import { EMBEDDING_REVISION } from '@/lib/recommender-model';
import { profileRevision, tasteSnapshot } from './profile-snapshot';
import { interactionState, profiles, recommendationSnapshots } from '@/lib/db/schema';
import {
  classifyCinematicFeatures,
  scoreTasteCandidate,
  TASTE_PROFILE_VERSION,
  type ExplicitTastePreference,
  type TasteCandidate,
} from './taste-model';
import { rerankDiverseCandidates } from './recommendation-ranking';
import { shortReason } from '@/lib/recommend/explain';
import { eligibleRecommendations } from './recommendation-read-model';
import { createRecommendationRefreshScheduler } from './recommendation-refresh-scheduler';
import { providerFeatureAssignments, tmdbTasteFields } from './provider-features';
import { HIGH_RATED_THRESHOLD } from './rating-rules';
import { clearSmartWatchlistOrderCache } from './smart-watchlist-order';

const snapshotKind = 'discovery';
const snapshotModelRevision = `discovery-v8:${TASTE_PROFILE_VERSION}:${EMBEDDING_REVISION}`;
type EligibleMatchResult = {
  payload: Awaited<ReturnType<typeof loadMatches>>;
  profileRevision: string | null;
  modelRevision: string | null;
};
const eligibleMatchCache = new Map<string, { expiresAt: number; value: Promise<EligibleMatchResult> }>();
const eligibleMatchCacheTtlMs = 3_000;
const scheduleRefresh = createRecommendationRefreshScheduler(async (profile, savedRevision) => {
  try {
    await refreshSnapshot(profile, savedRevision);
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    const message = cause instanceof Error ? cause.message : 'Unknown recommendation refresh error';
    const safeMessage = message.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '[id]').replace(/[\r\n]+/g, ' ').slice(0, 200);
    console.error('[recommendation-snapshot] refresh failed', safeMessage);
  }
});

export function requestRecommendationRefresh(profile: string) {
  eligibleMatchCache.delete(profile);
  clearSmartWatchlistOrderCache(profile);
  scheduleRefresh(profile, undefined, true);
}

const eligiblePersonalMatches = cache(async (profile: string) => {
  const db = getDatabase();
  if (!db) return { payload: [], profileRevision: null, modelRevision: null };
  const [snapshot] = await db.select({
    modelRevision: recommendationSnapshots.modelRevision,
    profileRevision: recommendationSnapshots.profileRevision,
    payload: recommendationSnapshots.payload,
  }).from(recommendationSnapshots).where(and(
    eq(recommendationSnapshots.profileId, profile),
    eq(recommendationSnapshots.kind, snapshotKind),
  )).limit(1);
  if (!snapshot || !isRecommendationPayload(snapshot.payload)) {
    return { payload: [], profileRevision: null, modelRevision: null };
  }
  return {
    payload: snapshot.payload,
    profileRevision: snapshot.profileRevision,
    modelRevision: snapshot.modelRevision,
  };
});

export async function personalMatches(profile?: string, depth = 24) {
  if (!profile) return [];
  if (!Number.isInteger(depth) || depth < 1) throw new RangeError('Invalid recommendation depth.');
  const now = Date.now();
  let entry = eligibleMatchCache.get(profile);
  if (!entry || entry.expiresAt <= now) {
    const value = eligiblePersonalMatches(profile);
    entry = { expiresAt: now + eligibleMatchCacheTtlMs, value };
    eligibleMatchCache.set(profile, entry);
    if (eligibleMatchCache.size > 24) eligibleMatchCache.delete(eligibleMatchCache.keys().next().value!);
    void value.catch(() => { if (eligibleMatchCache.get(profile) === entry) eligibleMatchCache.delete(profile); });
  } else {
    eligibleMatchCache.delete(profile);
    eligibleMatchCache.set(profile, entry);
  }
  const snapshot = await entry.value;
  if (snapshot.modelRevision === snapshotModelRevision && snapshot.profileRevision) {
    scheduleRefresh(profile, snapshot.profileRevision);
  } else scheduleRefresh(profile);
  const ids = snapshot.payload.map(match => match.id);
  const ineligible = new Set<string>();
  if (ids.length) {
    const liveStates = await getDatabase()?.select({ id: interactionState.mediaId }).from(interactionState).where(and(
      eq(interactionState.profileId, profile), inArray(interactionState.mediaId, ids), or(
        isNotNull(interactionState.rating), gt(interactionState.watchCount, 0),
        eq(interactionState.favorite, true), eq(interactionState.liked, true), eq(interactionState.watchlisted, true),
        eq(interactionState.wouldRecommend, true), eq(interactionState.wantsToRewatch, true),
        eq(interactionState.hidden, true), eq(interactionState.notInterested, true),
        isNotNull(interactionState.viewingStatus), gt(interactionState.snoozedUntil, new Date()),
      ),
    ));
    for (const row of liveStates ?? []) ineligible.add(row.id);
  }
  return eligibleRecommendations(snapshot.payload, ineligible).slice(0, depth);
}

export async function warmRecommendationSnapshots() {
  const db = getDatabase();
  if (!db) return;
  const existingProfiles = await db.select({ id: profiles.id }).from(profiles);
  for (const profile of existingProfiles) scheduleRefresh(profile.id);
}

async function refreshSnapshot(profile: string, savedRevision?: string) {
  const db = getDatabase();
  if (!db) return;
  const revision = await profileRevision(profile);
  if (savedRevision && revision === savedRevision) return;
  const payload = await loadMatches(profile);
  const publishedRevision = await profileRevision(profile);
  if (revision !== publishedRevision) {
    scheduleRefresh(profile, undefined, true);
    return;
  }
  await db.insert(recommendationSnapshots).values({
    profileId: profile,
    kind: snapshotKind,
    modelRevision: snapshotModelRevision,
    profileRevision: publishedRevision,
    payload,
  }).onConflictDoUpdate({
    target: [recommendationSnapshots.profileId, recommendationSnapshots.kind],
    set: {
      modelRevision: snapshotModelRevision,
      profileRevision: publishedRevision,
      payload,
      updatedAt: new Date(),
    },
  });
  eligibleMatchCache.delete(profile);
  clearSmartWatchlistOrderCache(profile);
}

function isRecommendationPayload(value: unknown): value is Awaited<ReturnType<typeof loadMatches>> {
  return Array.isArray(value) && value.every(item => !!item && typeof item === 'object' &&
    typeof (item as { id?: unknown }).id === 'string' &&
    typeof (item as { title?: unknown }).title === 'string' &&
    Number.isFinite((item as { score?: unknown }).score));
}

async function loadMatches(profile: string) {
  const db = getDatabase();
  if (!db || !profile) return [];

  const [semanticResult, snapshot] = await Promise.all([
    db.execute<RecommendationRow>(sql`
      WITH normalized_media AS (
        SELECT m.id, m.title, m.overview, m.release_year, m.kind, m.source_type, m.language,
          m.genres, m.themes, m.moods, m.directors, m.actors, e.embedding,
          metadata.payload AS tmdb_payload, omdb_metadata.payload AS omdb_payload,
          tvmaze_metadata.payload AS tvmaze_payload,
          CASE
            WHEN m.kind = 'series' THEN 'series:' || m.id::text
            WHEN m.kind = 'season' THEN 'series:' || coalesce(m.parent_id::text, m.id::text)
            WHEN m.kind = 'episode' THEN 'series:' || coalesce(
              CASE WHEN parent.kind = 'season' THEN parent.parent_id::text ELSE parent.id::text END, m.id::text)
            WHEN metadata.payload->'collection'->>'id' IS NOT NULL
              THEN 'collection:' || (metadata.payload->'collection'->>'id')
            ELSE 'title:' || m.id::text
          END AS group_key,
          CASE
            WHEN m.kind = 'series' THEN m.id::text
            WHEN m.kind = 'season' THEN m.parent_id::text
            WHEN m.kind = 'episode' THEN coalesce(
              CASE WHEN parent.kind = 'season' THEN parent.parent_id::text ELSE parent.id::text END, NULL)
            ELSE NULL
          END AS parent_series_id,
          metadata.payload->'collection'->>'id' AS collection_id
        FROM media m
        LEFT JOIN media parent ON parent.id = m.parent_id
        LEFT JOIN media_provider_metadata metadata
          ON metadata.media_id = m.id AND metadata.provider = 'tmdb'
        LEFT JOIN media_provider_metadata omdb_metadata
          ON omdb_metadata.media_id = m.id AND omdb_metadata.provider = 'omdb'
        LEFT JOIN media_provider_metadata tvmaze_metadata
          ON tvmaze_metadata.media_id = m.id AND tvmaze_metadata.provider = 'tvmaze'
        JOIN media_embeddings e ON e.media_id = m.id
          AND e.model_revision = ${EMBEDDING_REVISION}
          AND e.source_text = left(concat_ws(E'\\n', m.title, nullif(m.overview, '')), 4000)
      ), positive_base AS (
        SELECT normalized.*, normalized.title AS seed_title,
          s.rating, s.favorite, s.liked, s.would_recommend,
          (s.rating > ${HIGH_RATED_THRESHOLD} OR s.favorite OR s.liked OR s.would_recommend) AS strong_positive,
          CASE WHEN s.rating > ${HIGH_RATED_THRESHOLD}
            THEN 1.0 + 0.1 * greatest(0, s.rating - 7)
            WHEN s.favorite THEN 1.15 WHEN s.liked THEN 1.05 WHEN s.would_recommend THEN 1.0
            ELSE 0.5 END AS base_weight
        FROM normalized_media normalized
        JOIN interaction_state s ON s.media_id = normalized.id AND s.profile_id = ${profile}
        WHERE (s.favorite OR s.liked OR s.would_recommend OR s.rating > ${HIGH_RATED_THRESHOLD})
          AND NOT s.hidden AND NOT s.not_interested
      ), positive_seeds AS MATERIALIZED (
        SELECT positive_base.*,
          base_weight / sqrt(count(*) OVER (PARTITION BY group_key)::float) AS weight
        FROM positive_base
        ORDER BY strong_positive DESC, base_weight DESC, rating DESC NULLS LAST, id
        LIMIT 320
      ), negative_base AS (
        SELECT normalized.*, s.rating, s.not_interested,
          CASE WHEN s.not_interested THEN 1.0 ELSE (5.0 - s.rating) / 4.0 END AS base_weight
        FROM normalized_media normalized
        JOIN interaction_state s ON s.media_id = normalized.id AND s.profile_id = ${profile}
        WHERE (s.not_interested OR s.rating <= 4) AND NOT s.hidden
      ), negative_seeds AS MATERIALIZED (
        SELECT negative_base.*,
          base_weight / sqrt(count(*) OVER (PARTITION BY group_key)::float) AS weight
        FROM negative_base
        ORDER BY not_interested DESC, rating ASC NULLS LAST, id
        LIMIT 72
      ), candidates AS (
        SELECT normalized.*
        FROM normalized_media normalized
        WHERE normalized.kind IN ('movie', 'series')
          AND btrim(normalized.title) <> '' AND upper(btrim(normalized.title)) <> 'NULL'
          AND NOT EXISTS (
            SELECT 1 FROM interaction_state s
            WHERE s.profile_id = ${profile} AND s.media_id = normalized.id
              AND (s.rating IS NOT NULL OR s.watch_count > 0 OR s.favorite OR s.liked
                OR s.watchlisted OR s.would_recommend OR s.wants_to_rewatch OR s.hidden OR s.not_interested
                OR s.viewing_status IS NOT NULL)
          )
      ), positive_scores AS MATERIALIZED (
        SELECT c.id,
          p.seed_title, p.id AS seed_id, p.rating AS seed_rating, p.favorite AS seed_favorite,
          p.group_key, p.weight, p.strong_positive,
          greatest(0.0, least(1.0, 1 - (c.embedding <=> p.embedding))) AS similarity
        FROM candidates c CROSS JOIN positive_seeds p
      ), positive_ranked AS (
        SELECT id,
          0.30 * max(similarity) +
            0.40 * sum(similarity * weight) / nullif(sum(weight), 0) +
            0.30 * least(1.0, ln(1.0 + count(DISTINCT group_key)
              FILTER (WHERE strong_positive AND similarity >= 0.35)) / ln(6.0)) AS positive_score,
          (array_agg(seed_title ORDER BY similarity * weight DESC, seed_title))[1] AS seed_title,
          (array_agg(seed_id ORDER BY similarity * weight DESC, seed_title))[1] AS seed_id,
          (array_agg(seed_rating ORDER BY similarity * weight DESC, seed_title))[1] AS seed_rating,
          (array_agg(seed_favorite ORDER BY similarity * weight DESC, seed_title))[1] AS seed_favorite,
          count(DISTINCT group_key) FILTER (WHERE strong_positive AND similarity >= 0.35)::int AS support
        FROM positive_scores
        GROUP BY id
      ), negative_scores AS MATERIALIZED (
        SELECT c.id, n.group_key, n.weight,
          greatest(0.0, least(1.0, 1 - (c.embedding <=> n.embedding))) AS similarity
        FROM candidates c CROSS JOIN negative_seeds n
      ), negative_ranked AS MATERIALIZED (
        SELECT id, sum(similarity * weight) / nullif(sum(weight), 0) AS negative_score
        FROM negative_scores GROUP BY id
      ), trakt_related_raw AS MATERIALIZED (
        SELECT identity.media_id AS id, positive.group_key, positive.weight, related.ordinality
        FROM positive_seeds positive
        JOIN media_provider_metadata trakt ON trakt.media_id = positive.id
          AND positive.kind IN ('movie', 'series')
          AND trakt.provider = 'trakt' AND trakt.status = 'complete'
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(trakt.payload->'related') = 'array' THEN trakt.payload->'related' ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS related(item, ordinality)
        JOIN media_identifiers identity ON identity.provider = 'tmdb'
          AND identity.kind = positive.kind
          AND identity.external_id = related.item->>'tmdbId'
        JOIN candidates candidate ON candidate.id = identity.media_id
      ), trakt_related_ranked AS MATERIALIZED (
        SELECT id, least(1.0, sum(least(weight, 1.0) / (ordinality + 2.0)) /
          sqrt(count(DISTINCT group_key)::float)) AS trakt_score
        FROM trakt_related_raw
        GROUP BY id
      )
      SELECT positive.id, candidate.title, positive.seed_title, positive.seed_id,
        positive.seed_rating, positive.seed_favorite,
        greatest(0.0, least(1.0, positive.positive_score - coalesce(negative.negative_score, 0) * 0.25 +
          0.08 * coalesce(trakt.trakt_score, 0))) AS semantic_score,
        coalesce(trakt.trakt_score, 0)::float AS trakt_score,
        positive.support, candidate.genres, candidate.themes, candidate.moods, candidate.overview,
        candidate.release_year, candidate.kind, candidate.source_type, candidate.language,
        candidate.collection_id, candidate.parent_series_id, candidate.directors, candidate.actors,
        candidate.tmdb_payload, candidate.omdb_payload, candidate.tvmaze_payload
      FROM positive_ranked positive
      JOIN candidates candidate ON candidate.id = positive.id
      LEFT JOIN negative_ranked negative ON negative.id = positive.id
      LEFT JOIN trakt_related_ranked trakt ON trakt.id = positive.id
      ORDER BY semantic_score DESC, positive.support DESC, positive.id
      LIMIT 120
    `),
    tasteSnapshot(profile),
  ]);
  const preferences: ExplicitTastePreference[] = snapshot.preferences.map(item => ({
    dimension: item.dimension, value: item.value, state: item.state, horizon: item.horizon, expiresAt: item.expiresAt,
  }));
  const { taste } = snapshot;
  const learnedGenres = taste.features.filter(item => item.dimension === 'genre' && item.positiveStrength >= 0.2)
    .slice(0, 12).map(item => item.value);
  const learnedThemes = taste.features.filter(item => item.dimension === 'theme' && item.positiveStrength >= 0.25)
    .slice(0, 24).map(item => item.value);
  const learnedCreators = taste.features.filter(item => item.dimension === 'creator' && item.positiveStrength >= 0.3)
    .slice(0, 18).map(item => item.value);
  const interests = [
    ...preferences,
    ...taste.features.filter(item => item.positiveStrength >= 0.25)
      .filter(item => item.dimension !== 'creator'),
  ];
  const structuredConditions = buildStructuredConditions(learnedGenres, learnedThemes, learnedCreators, interests);
  const structuredResult = structuredConditions.length
    ? await db.execute<RecommendationRow>(sql`
      SELECT m.id, m.title, NULL::text AS seed_title, NULL::uuid AS seed_id,
        NULL::real AS seed_rating, false AS seed_favorite, NULL::float AS semantic_score, 0::float AS trakt_score,
        0::int AS support, m.genres, m.themes, m.moods, m.overview, m.release_year, m.kind,
        m.source_type, m.language, m.directors, m.actors, metadata.payload->'collection'->>'id' AS collection_id,
        metadata.payload AS tmdb_payload, omdb_metadata.payload AS omdb_payload,
        tvmaze_metadata.payload AS tvmaze_payload,
        CASE
          WHEN m.kind = 'series' THEN m.id::text
          WHEN m.kind = 'season' THEN m.parent_id::text
          WHEN m.kind = 'episode' THEN (
            SELECT CASE WHEN parent.kind = 'season' THEN parent.parent_id::text ELSE parent.id::text END
            FROM media parent WHERE parent.id = m.parent_id
          )
          ELSE NULL
        END AS parent_series_id
      FROM media m
      LEFT JOIN media_provider_metadata metadata
        ON metadata.media_id = m.id AND metadata.provider = 'tmdb'
      LEFT JOIN media_provider_metadata omdb_metadata
        ON omdb_metadata.media_id = m.id AND omdb_metadata.provider = 'omdb'
      LEFT JOIN media_provider_metadata tvmaze_metadata
        ON tvmaze_metadata.media_id = m.id AND tvmaze_metadata.provider = 'tvmaze'
      WHERE m.kind IN ('movie', 'series')
        AND btrim(m.title) <> '' AND upper(btrim(m.title)) <> 'NULL'
        AND (${sql.join(structuredConditions, sql` OR `)})
        AND NOT EXISTS (
          SELECT 1 FROM interaction_state s
          WHERE s.profile_id = ${profile} AND s.media_id = m.id
            AND (s.rating IS NOT NULL OR s.watch_count > 0 OR s.favorite OR s.liked
              OR s.watchlisted OR s.would_recommend OR s.wants_to_rewatch OR s.hidden OR s.not_interested
              OR s.viewing_status IS NOT NULL)
        )
      ORDER BY m.community_rating DESC NULLS LAST, m.community_votes DESC NULLS LAST, m.id
      LIMIT 80
    `)
    : { rows: [] as RecommendationRow[] };

  const byId = new Map<string, { row: RecommendationRow; sources: Set<string> }>();
  for (const row of semanticResult.rows) byId.set(row.id, {
    row,
    sources: new Set(['semantic', ...(Number(row.trakt_score ?? 0) > 0 ? ['trakt'] : [])]),
  });
  for (const row of structuredResult.rows) {
    const existing = byId.get(row.id);
    if (existing) existing.sources.add('structured');
    else byId.set(row.id, { row, sources: new Set(['structured']) });
  }
  const scored = [...byId.values()].flatMap(({ row, sources }) => {
    const tmdbFields = tmdbTasteFields(row.tmdb_payload);
    const candidate: TasteCandidate = {
      mediaId: row.id,
      title: row.title,
      genres: tmdbFields.genres,
      themes: tmdbFields.themes,
      moods: tmdbFields.moods,
      directors: tmdbFields.directors,
      actors: tmdbFields.actors,
      language: tmdbFields.language,
      kind: mediaKind(row.kind),
      sourceType: row.source_type,
      overview: tmdbFields.overview,
      releaseYear: tmdbFields.releaseYear,
      featureSources: {
        genres: 'tmdb', themes: 'tmdb', moods: 'catalog', directors: 'tmdb', actors: 'tmdb',
        language: 'tmdb', overview: 'tmdb',
      },
      featureAssignments: providerFeatureAssignments(row.id, row.tmdb_payload, row.omdb_payload, row.tvmaze_payload),
    };
    const tasteScore = scoreTasteCandidate(taste, candidate, preferences);
    if (tasteScore.excluded) return [];
    const semanticScore = Number(row.semantic_score ?? 0);
    const structuredScore = Math.max(0, Math.min(1, 0.5 + tasteScore.score * 0.12));
    const traktScore = Number(row.trakt_score ?? 0);
    const score = 0.60 * structuredScore + 0.32 * semanticScore + 0.08 * traktScore;
    const explanation = tasteScore.reasons[0] ??
      (row.seed_title ? `Similar story and themes to ${row.seed_title}` : 'Matches your taste profile');
    const short_reason = shortReason({
      dominantFeature: tasteScore.matchingInterests[0],
      seedTitle: row.seed_title,
      seedRating: row.seed_rating === null ? null : Number(row.seed_rating),
      seedFavorite: Boolean(row.seed_favorite),
      candidateKind: row.kind,
      candidateLanguage: candidate.language,
      candidateGenres: candidate.genres ?? [],
      candidateDirectors: candidate.directors ?? [],
      candidateActors: candidate.actors ?? [],
      candidateSourceType: row.source_type,
      positiveFeatures: taste.features.filter(feature => feature.positiveStrength > 0.15)
        .map(feature => `${feature.dimension}:${feature.value}`),
    });
    return [{
      id: row.id,
      title: row.title,
      seed_title: row.seed_title ?? '',
      seed_id: row.seed_id ?? '',
      seed_rating: row.seed_rating === null ? null : Number(row.seed_rating),
      seed_favorite: Boolean(row.seed_favorite),
      score,
      support: Number(row.support ?? 0),
      genres: candidate.genres ?? [],
      themes: candidate.themes ?? [],
      moods: candidate.moods ?? [],
      overview: candidate.overview,
      release_year: candidate.releaseYear,
      kind: row.kind,
      source_type: row.source_type,
      language: candidate.language,
      collection_id: row.collection_id,
      parent_series_id: row.parent_series_id,
      retrieval_sources: [...sources],
      source_scores: { semantic: semanticScore, structured: structuredScore, trakt: traktScore },
      matching_interest_ids: tasteScore.matchingInterests,
      explanation,
      short_reason,
      features: classifyCinematicFeatures(candidate)
        .map(item => `${item.dimension}:${item.value.toLocaleLowerCase('en-US')}`),
    }];
  });
  const ranked = rerankDiverseCandidates(scored.map(item => ({
    id: item.id,
    score: Math.max(0, Math.min(1, item.score)),
    groupId: item.collection_id ? `collection:${item.collection_id}` :
      item.parent_series_id ? `series:${item.parent_series_id}` : null,
    features: item.features,
    sources: item.retrieval_sources,
  })), { limit: scored.length || 1, maxPerGroup: 2, diversity: 0.16 });
  const resultById = new Map(scored.map(item => [item.id, item]));
  return ranked.flatMap(item => {
    const result = resultById.get(item.id);
    return result ? [{ ...result, score: item.score, rerank_score: item.rerankScore, redundancy: item.redundancy }] : [];
  });
}

type RecommendationRow = {
  id: string;
  title: string;
  seed_title: string | null;
  seed_id: string | null;
  seed_rating: number | null;
  seed_favorite: boolean | null;
  semantic_score: number | null;
  trakt_score: number | null;
  support: number | null;
  genres: string[] | null;
  themes: string[] | null;
  moods: string[] | null;
  directors: string[] | null;
  actors: string[] | null;
  overview: string | null;
  release_year: number | null;
  kind: string;
  source_type: string | null;
  language: string | null;
  collection_id: string | null;
  parent_series_id: string | null;
  tmdb_payload: Record<string, unknown> | null;
  omdb_payload: Record<string, unknown> | null;
  tvmaze_payload: Record<string, unknown> | null;
};

function mediaKind(value: string): TasteCandidate['kind'] {
  return value === 'movie' || value === 'series' || value === 'season' || value === 'episode' ? value : undefined;
}

function buildStructuredConditions(
  learnedGenres: string[],
  learnedThemes: string[],
  learnedCreators: string[],
  interests: Array<{ dimension: string; value: string; state?: string }>,
): SQL[] {
  const predicates: SQL[] = [];
  const values = (dimension: string) => interests.filter(item => item.dimension === dimension &&
    (item.state === undefined || item.state === 'strong' || item.state === 'interested')).map(item => item.value);
  const lower = (items: string[]) => items.map(item => item.toLocaleLowerCase('en-US'));
  const genres = [...new Set([...values('genre'), ...learnedGenres])].slice(0, 12);
  const themes = [...new Set([...values('theme'), ...learnedThemes])].slice(0, 24);
  const creators = [...new Set([...values('creator'), ...learnedCreators])].slice(0, 18);
  const writers = [...new Set(values('writer'))].slice(0, 12);
  const studios = [...new Set(values('studio'))].slice(0, 10);
  const networks = [...new Set(values('network'))].slice(0, 10);
  const countries = [...new Set(values('country'))].slice(0, 10);
  const franchises = [...new Set(values('franchise'))].slice(0, 12);
  const characters = [...new Set(values('character'))].slice(0, 12);
  const featureList = (items: string[]) => sql.join(lower(items).map(value => sql`${value}`), sql`, `);
  const providerArray = (field: string, wanted: string[], property = 'name') => {
    if (!wanted.length) return;
    predicates.push(sql`EXISTS (
      SELECT 1 FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(metadata.payload->${field}) = 'array' THEN metadata.payload->${field} ELSE '[]'::jsonb END
      ) AS provider_item
      WHERE lower(coalesce(provider_item->>${property}, '')) IN (${featureList(wanted)})
    )`);
  };
  if (genres.length) predicates.push(sql`EXISTS (
    SELECT 1 FROM unnest(coalesce(m.genres, ARRAY[]::text[])) AS feature(value)
    WHERE lower(feature.value) IN (${sql.join(lower(genres).map(value => sql`${value}`), sql`, `)})
  )`);
  if (themes.length) predicates.push(sql`EXISTS (
    SELECT 1 FROM unnest(coalesce(m.themes, ARRAY[]::text[]) || coalesce(m.moods, ARRAY[]::text[])) AS feature(value)
    WHERE lower(feature.value) IN (${sql.join(lower(themes).map(value => sql`${value}`), sql`, `)})
  )`);
  if (creators.length) predicates.push(sql`EXISTS (
    SELECT 1 FROM unnest(coalesce(m.directors, ARRAY[]::text[]) || coalesce(m.actors, ARRAY[]::text[])) AS feature(value)
    WHERE lower(feature.value) IN (${sql.join(lower(creators).map(value => sql`${value}`), sql`, `)})
  )`);
  if (writers.length) {
    predicates.push(sql`EXISTS (
      SELECT 1 FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(metadata.payload->'crewCredits') = 'array' THEN metadata.payload->'crewCredits' ELSE '[]'::jsonb END
      ) AS writer_credit
      WHERE lower(coalesce(writer_credit->>'name', '')) IN (${featureList(writers)})
        AND lower(coalesce(writer_credit->>'job', '')) IN ('writer', 'screenplay', 'story', 'teleplay')
    )`);
    predicates.push(sql`EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(omdb_metadata.payload->'writers') = 'array' THEN omdb_metadata.payload->'writers' ELSE '[]'::jsonb END
      ) AS writer(value) WHERE lower(writer.value) IN (${featureList(writers)})
    )`);
  }
  providerArray('productionCompanies', studios);
  if (networks.length) {
    predicates.push(sql`EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(metadata.payload->'networks') = 'array' THEN metadata.payload->'networks' ELSE '[]'::jsonb END
      ) AS network(value) WHERE lower(network.value) IN (${featureList(networks)})
    )`);
    predicates.push(sql`lower(coalesce(tvmaze_metadata.payload->>'network', '')) IN (${featureList(networks)}) OR
      lower(coalesce(tvmaze_metadata.payload->>'webChannel', '')) IN (${featureList(networks)})`);
  }
  if (countries.length) {
    predicates.push(sql`EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(metadata.payload->'productionCountries') = 'array' THEN metadata.payload->'productionCountries' ELSE '[]'::jsonb END
      ) AS country(value) WHERE lower(country.value) IN (${featureList(countries)})
    )`);
    predicates.push(sql`EXISTS (SELECT 1 FROM unnest(string_to_array(coalesce(omdb_metadata.payload->>'country', ''), ',')) AS country(value)
      WHERE lower(trim(country.value)) IN (${featureList(countries)}))`);
  }
  if (franchises.length) predicates.push(sql`lower(coalesce(metadata.payload->'collection'->>'name', '')) IN (${featureList(franchises)})`);
  providerArray('castCredits', characters, 'character');

  const termsBySubgenre: Record<string, string[]> = {
    anime: ['anime', 'manga', 'japanese animation'],
    'action anime': ['anime', 'manga'],
    'fantasy anime': ['anime', 'manga'],
    superhero: ['superhero', 'super hero', 'comic book', 'marvel', 'dc comics', 'avengers', 'batman', 'spider-man'],
    'historical fiction': ['historical fiction', 'period drama', 'historical drama', 'medieval', 'ancient rome', 'ancient greece', 'samurai'],
    'epic fantasy': ['epic fantasy', 'high fantasy', 'mythology', 'wizard', 'dragon', 'kingdom'],
    'war stories': ['warfare', 'military drama', 'battlefield', 'military conflict'],
  };
  const subgenres = values('subgenre').slice(0, 12);
  const searchTerms = [...new Set(subgenres.flatMap(item =>
    termsBySubgenre[item.toLocaleLowerCase('en-US')] ?? [item.toLocaleLowerCase('en-US')]))];
  if (searchTerms.length) {
    const text = sql`lower(concat_ws(' ', m.title, m.overview,
      array_to_string(coalesce(m.themes, ARRAY[]::text[]) || coalesce(m.moods, ARRAY[]::text[]), ' ')))`;
    predicates.push(sql`(${sql.join(searchTerms.map(term => sql`${text} LIKE ${`%${term}%`}`), sql` OR `)})`);
  }
  const combinations = values('combination')
    .map(item => item.split(/\s+\+\s+/).map(part => part.toLocaleLowerCase('en-US')))
    .filter(parts => parts.length === 2).slice(0, 20);
  if (combinations.length) predicates.push(sql`(${sql.join(combinations.map(parts => sql`(
    SELECT count(DISTINCT lower(feature.value)) FROM unnest(coalesce(m.genres, ARRAY[]::text[])) AS feature(value)
    WHERE lower(feature.value) IN (${sql.join(parts.map(part => sql`${part}`), sql`, `)})
  ) = 2`), sql` OR `)})`);
  const types = values('mediaType').map(value => value.toLocaleLowerCase('en-US'));
  if (types.includes('movie')) predicates.push(sql`m.kind = 'movie'`);
  if (types.includes('tv series') || types.includes('series')) predicates.push(sql`m.kind = 'series'`);
  const languages = values('language').slice(0, 8);
  if (languages.length) predicates.push(sql`lower(m.language) IN (${sql.join(lower(languages).map(value => sql`${value}`), sql`, `)})`);
  const eras = values('era').flatMap(value => {
    const match = /^((?:18|19|20)\d0)s$/i.exec(value);
    return match ? [Number(match[1])] : [];
  });
  if (eras.length) predicates.push(sql`(${sql.join(eras.map(year => sql`m.release_year BETWEEN ${year} AND ${year + 9}`), sql` OR `)})`);
  return predicates;
}

export async function embedQuery(text: string) {
  const { RECOMMENDER_URL, RECOMMENDER_API_TOKEN } = process.env;
  if (!RECOMMENDER_URL || !RECOMMENDER_API_TOKEN) return null;
  try {
    const response = await fetch(new URL('/v1/embeddings', RECOMMENDER_URL), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RECOMMENDER_API_TOKEN}` },
      body: JSON.stringify({ texts: [text] }),
    });
    if (!response.ok) return null;
    const { modelRevision, vectors } = await response.json();
    const vector: unknown = vectors?.[0];
    if (modelRevision === EMBEDDING_REVISION && Array.isArray(vector) && vector.length === 384 &&
      vector.every(value => typeof value === 'number' && Number.isFinite(value))) return vector as number[];
  } catch {
    // The catalog remains searchable while the optional encoder is unavailable.
  }
  return null;
}
