import { Pool } from 'pg';
import { databaseUrl } from '../src/lib/db/url';
import { evaluateHeldoutRatings, chronologicalHoldout, groupedChronologicalHoldout } from '../src/lib/cinema/recommendation-evaluation';
import { mediaFeatureSources, providerFeatureAssignments } from '../src/lib/cinema/provider-features';
import type { DatedTasteEvidence } from '../src/lib/cinema/recommendation-evaluation';

type ArchiveRow = {
  media_id: string;
  title: string;
  rating: number | null;
  rated_at: Date | null;
  kind: string;
  source_type: string | null;
  language: string | null;
  release_year: number | null;
  genres: string[] | null;
  themes: string[] | null;
  moods: string[] | null;
  directors: string[] | null;
  actors: string[] | null;
  overview: string | null;
  parent_series_id: string | null;
  tmdb_payload: Record<string, unknown> | null;
  omdb_payload: Record<string, unknown> | null;
  tvmaze_payload: Record<string, unknown> | null;
};

function safeNumber(value: number | null) {
  return value === null ? null : Number(value);
}

function evaluate(training: DatedTasteEvidence[], holdout: DatedTasteEvidence[]) {
  if (training.length < 20 || holdout.length < 5) {
    return { status: 'insufficient-data', training: training.length, holdout: holdout.length };
  }
  return {
    status: 'evaluated',
    training: training.length,
    holdout: holdout.length,
    results: evaluateHeldoutRatings(training, holdout),
    priorSensitivity: [0.5, 1, 2, 3].map(prior => ({
      prior,
      metrics: evaluateHeldoutRatings(training, holdout, [0.1], prior).quantityFirst[0].metrics,
    })),
    specificitySensitivity: [0, 0.15, 0.35, 0.5].map(specificityDamping => ({
      specificityDamping,
      metrics: evaluateHeldoutRatings(training, holdout, [0.1], 1, specificityDamping).quantityFirst[0].metrics,
    })),
  };
}

async function main() {
  const connectionString = databaseUrl();
  if (!connectionString) throw new Error('Database connection is unavailable.');
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000, max: 1 });
  try {
    const result = await pool.query<ArchiveRow>(`
      SELECT media.id AS media_id, media.title, state.rating, state.rated_at,
        media.kind, media.source_type, media.language, media.release_year,
        media.genres, media.themes, media.moods, media.directors, media.actors, media.overview,
        CASE
          WHEN media.kind = 'series' THEN media.id
          WHEN media.kind = 'season' THEN media.parent_id
          WHEN media.kind = 'episode' AND media.parent_kind = 'series' THEN media.parent_id
          WHEN media.kind = 'episode' AND media.parent_kind = 'season' THEN (
            SELECT season.parent_id FROM media season
            WHERE season.id = media.parent_id AND season.kind = 'season'
          )
          ELSE NULL
        END AS parent_series_id,
        tmdb.payload AS tmdb_payload, omdb.payload AS omdb_payload, tvmaze.payload AS tvmaze_payload
      FROM interaction_state state
      JOIN media ON media.id = state.media_id
      LEFT JOIN media_provider_metadata tmdb ON tmdb.media_id = media.id AND tmdb.provider = 'tmdb'
      LEFT JOIN media_provider_metadata omdb ON omdb.media_id = media.id AND omdb.provider = 'omdb'
      LEFT JOIN media_provider_metadata tvmaze ON tvmaze.media_id = media.id AND tvmaze.provider = 'tvmaze'
      WHERE state.profile_id = (SELECT profile_id FROM local_accounts WHERE username = 'personal' LIMIT 1)
        AND state.rating IS NOT NULL AND state.rated_at IS NOT NULL AND NOT state.hidden
      ORDER BY state.rated_at, media.id
    `);
    const evidence = result.rows.map(row => ({
      mediaId: row.media_id,
      title: row.title,
      rating: safeNumber(row.rating),
      ratedAt: row.rated_at!,
      favorite: false,
      liked: false,
      wouldRecommend: false,
      notInterested: false,
      kind: row.kind === 'movie' || row.kind === 'series' || row.kind === 'season' || row.kind === 'episode' ? row.kind : undefined,
      sourceType: row.source_type,
      language: row.language,
      releaseYear: row.release_year,
      genres: row.genres,
      themes: row.themes,
      moods: row.moods,
      directors: row.directors,
      actors: row.actors,
      overview: row.overview,
      parentSeriesId: row.parent_series_id,
      collectionId: typeof row.tmdb_payload?.collection === 'object' && row.tmdb_payload.collection !== null
        ? String((row.tmdb_payload.collection as Record<string, unknown>).id ?? '') || null : null,
      featureSources: mediaFeatureSources(row, row.tmdb_payload, row.omdb_payload),
      featureAssignments: providerFeatureAssignments(row.media_id, row.tmdb_payload, row.omdb_payload, row.tvmaze_payload),
    })) as DatedTasteEvidence[];
    const chronological = chronologicalHoldout(evidence);
    const grouped = groupedChronologicalHoldout(evidence);
    console.log(JSON.stringify({
      scope: 'held-out rated titles only; unrated catalog titles are not treated as negatives; does not measure candidate retrieval recall',
      datedRatedTitles: evidence.length,
      chronological: evaluate(chronological.training, chronological.holdout),
      groupedSeriesAndFranchise: evaluate(grouped.training, grouped.holdout),
    }));
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    ? error.code : 'evaluation_failed';
  console.error(JSON.stringify({ status: 'failed', code }));
  process.exitCode = 1;
});
