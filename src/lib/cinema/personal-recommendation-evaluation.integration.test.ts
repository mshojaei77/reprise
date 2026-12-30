import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { communityRatingsForTitle } from './community-relative';
import { groupedChronologicalHoldout, evaluateHeldoutRatings } from './recommendation-evaluation';
import { providerFeatureAssignments, tmdbTasteFields } from './provider-features';
import type { TasteEvidence } from './taste-model';

const enabled = process.env.WATCHIFY_PERSONAL_EVALUATION === 'true';

const databaseSql = String.raw`
  SELECT title.id AS "mediaId", title.title, title.kind, title.source_type AS "sourceType",
    title.overview, title.release_year AS "releaseYear", title.genres, title.directors,
    title.actors, title.themes, title.moods, title.language,
    state.rating, state.favorite, state.liked, state.would_recommend AS "wouldRecommend",
    state.not_interested AS "notInterested",
    coalesce(state.rating_updated_at, state.rated_at) AS "ratedAt",
    CASE WHEN title.kind = 'series' THEN 'series:' || title.id::text
      WHEN tmdb.payload->'collection'->>'id' IS NOT NULL
        THEN 'collection:' || (tmdb.payload->'collection'->>'id')
      ELSE 'title:' || title.id::text END AS "groupId",
    title.community_rating AS "communityRating", title.community_votes AS "communityVotes",
    title.community_rating_provider AS "communityRatingProvider",
    title.imdb_rating_snapshot AS "imdbRatingSnapshot", title.imdb_votes_snapshot AS "imdbVotesSnapshot",
    imdb.external_id AS "imdbProviderTitleId",
    jsonb_build_object(
      'tmdbId', tmdb.payload->'tmdbId', 'imdbId', tmdb.payload->'imdbId',
      'genres', tmdb.payload->'genres', 'themes', tmdb.payload->'themes',
      'directors', tmdb.payload->'directors', 'actors', tmdb.payload->'actors',
      'language', tmdb.payload->'language', 'overview', tmdb.payload->'overview',
      'releaseYear', tmdb.payload->'releaseYear', 'crewCredits', tmdb.payload->'crewCredits',
      'productionCompanies', tmdb.payload->'productionCompanies', 'networks', tmdb.payload->'networks',
      'productionCountries', tmdb.payload->'productionCountries', 'castCredits', tmdb.payload->'castCredits'
    ) AS "tmdbPayload",
    jsonb_build_object('imdbId', omdb.payload->'imdbId', 'genres', omdb.payload->'genres',
      'writers', omdb.payload->'writers', 'Writer', omdb.payload->'Writer',
      'country', omdb.payload->'country', 'Country', omdb.payload->'Country',
      'imdbRating', omdb.payload->'imdbRating', 'imdbVotes', omdb.payload->'imdbVotes') AS "omdbPayload",
    jsonb_build_object('tvmazeId', tvmaze.payload->'tvmazeId', 'genres', tvmaze.payload->'genres',
      'network', tvmaze.payload->'network', 'webChannel', tvmaze.payload->'webChannel',
      'premiered', tvmaze.payload->'premiered') AS "tvmazePayload"
  FROM local_accounts account
  JOIN interaction_state state ON state.profile_id = account.profile_id
  JOIN media title ON title.id = state.media_id
  LEFT JOIN media_provider_metadata tmdb ON tmdb.media_id = title.id AND tmdb.provider = 'tmdb'
  LEFT JOIN media_provider_metadata omdb ON omdb.media_id = title.id AND omdb.provider = 'omdb'
  LEFT JOIN media_provider_metadata tvmaze ON tvmaze.media_id = title.id AND tvmaze.provider = 'tvmaze'
  LEFT JOIN media_identifiers imdb ON imdb.media_id = title.id AND imdb.provider = 'imdb'
  WHERE account.username = $1 AND state.rating IS NOT NULL AND title.kind IN ('movie', 'series')
`;

const query = String.raw`
import pg from 'pg';
import { databaseConnectionString } from './deploy/database.mjs';
const pool = new pg.Pool({ connectionString: databaseConnectionString(), max: 1 });
try {
  const username = process.env.REPRISE_LOCAL_PROFILE_USERNAME;
  if (!username) throw new Error('profile_unavailable');
  const result = await pool.query(${JSON.stringify(databaseSql)}, [username]);
  process.stdout.write(JSON.stringify(result.rows));
} catch {
  process.stderr.write('evaluation_query_failed\n');
  process.exitCode = 1;
} finally {
  await pool.end();
}
`;

type ArchiveRow = TasteEvidence & {
  ratedAt: string | Date;
  communityRating: number | null;
  communityVotes: number | null;
  communityRatingProvider: string | null;
  imdbRatingSnapshot: number | null;
  imdbVotesSnapshot: number | null;
  imdbProviderTitleId: string | null;
  tmdbPayload: Record<string, unknown> | null;
  omdbPayload: Record<string, unknown> | null;
  tvmazePayload: Record<string, unknown> | null;
};

describe.skipIf(!enabled)('local personal archive recommendation evaluation', () => {
  it('runs a grouped chronological held-out evaluation without exposing title data', () => {
    const container = process.env.WATCHIFY_WEB_CONTAINER || 'reprise-personal-web-1';
    const result = spawnSync('docker', [
      'exec', container, 'node', '--input-type=module', '-e', query,
    ], { encoding: 'utf8', timeout: 45_000, maxBuffer: 16 * 1024 * 1024 });
    if (result.status !== 0 || !result.stdout) {
      const failure = (result.error as NodeJS.ErrnoException | undefined)?.code ??
        (result.stderr.trim() ? 'query_failed' : result.signal ?? 'unknown_error');
      throw new Error(`Could not read local evaluation evidence (${failure}); personal data was not emitted.`);
    }
    const rows = JSON.parse(result.stdout) as ArchiveRow[];
    const evidence = rows.map(row => {
      const tmdb = row.tmdbPayload ?? {};
      const omdb = row.omdbPayload ?? {};
      const tvmaze = row.tvmazePayload ?? {};
      const fields = tmdbTasteFields(tmdb);
      return {
        ...row,
        ...fields,
        rating: row.rating,
        ratedAt: row.ratedAt,
        communityRatings: communityRatingsForTitle({
          mediaId: row.mediaId,
          kind: row.kind ?? '',
          communityRating: row.communityRating,
          communityVotes: row.communityVotes,
          communityRatingProvider: row.communityRatingProvider,
          imdbRating: omdb.imdbRating,
          imdbVotes: omdb.imdbVotes,
          imdbRatingSnapshot: row.imdbRatingSnapshot,
          imdbVotesSnapshot: row.imdbVotesSnapshot,
          imdbProviderTitleId: row.imdbProviderTitleId,
        }),
        featureSources: {
          genres: 'tmdb', themes: 'tmdb', moods: 'catalog', directors: 'tmdb',
          actors: 'tmdb', language: 'tmdb', overview: 'tmdb',
        },
        featureAssignments: providerFeatureAssignments(row.mediaId, tmdb, omdb, tvmaze),
      } satisfies TasteEvidence & { ratedAt: string | Date };
    });
    const split = groupedChronologicalHoldout(evidence, 0.2);
    expect(split.training.length).toBeGreaterThan(0);
    expect(split.holdout.length).toBeGreaterThan(0);
    const report = evaluateHeldoutRatings(split.training, split.holdout);
    const summary = {
      ratedTitles: evidence.length,
      trainingTitles: split.training.length,
      holdoutTitles: split.holdout.length,
      trainingTitlesWithCommunityRatings: split.training.filter(item => item.communityRatings?.length).length,
      usedCurrentCommunityObservations: true,
      baselineNdcgAt10: report.legacyRatingIntensity.ndcgAt10,
      communityAdjustments: report.communityRelative.map(item => ({
        adjustment: item.adjustment,
        precisionAt10: item.metrics.precisionAt10,
        recallAt10: item.metrics.recallAt10,
        ndcgAt10: item.metrics.ndcgAt10,
        pairwiseAccuracy: item.metrics.pairwiseAccuracy,
        diversityAt10: item.metrics.intraListDiversityAt10,
      })),
    };
    expect(Number.isFinite(summary.baselineNdcgAt10)).toBe(true);
    expect(summary.communityAdjustments.every(item => Number.isFinite(item.ndcgAt10))).toBe(true);
    console.log(JSON.stringify(summary));
  }, 60_000);
});
