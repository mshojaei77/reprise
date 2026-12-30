import 'server-only';
import { sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { rankHomeShelves, type HomeShelfEvidence, type HomeShelfKey } from './home-module-ranking';
import { HIGH_RATED_THRESHOLD } from './rating-rules';

export type DiscoveryMetrics = { impressions: number; opened: number; successful: number; repeated: number };

export async function discoveryMetrics(profile: string): Promise<DiscoveryMetrics> {
  const result = await getDatabase()?.execute<DiscoveryMetrics>(sql`
    WITH recent AS (
      SELECT profile_id, media_id, presented_at, opened_at
      FROM recommendation_exposures
      WHERE profile_id = ${profile} AND presented_at >= now() - interval '90 days'
    )
    SELECT COUNT(*)::int AS impressions,
      COUNT(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened,
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM interaction_state state
        WHERE state.profile_id = recent.profile_id AND state.media_id = recent.media_id
          AND state.rating > ${HIGH_RATED_THRESHOLD}
          AND coalesce(state.rating_updated_at, state.rated_at) >= recent.presented_at
      ))::int AS successful,
      GREATEST(COUNT(*) - COUNT(DISTINCT media_id), 0)::int AS repeated
    FROM recent
  `);
  return result?.rows[0] ?? { impressions: 0, opened: 0, successful: 0, repeated: 0 };
}

export async function homeShelfOrder(profile: string): Promise<HomeShelfKey[]> {
  const result = await getDatabase()?.execute<{ surface: string; impressions: number; successful: number }>(sql`
    SELECT surface, count(*)::int AS impressions,
      count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM interaction_state state
        WHERE state.profile_id = recommendation_exposures.profile_id
          AND state.media_id = recommendation_exposures.media_id
          AND state.rating > ${HIGH_RATED_THRESHOLD}
          AND coalesce(state.rating_updated_at, state.rated_at) >= recommendation_exposures.presented_at
      ))::int AS successful
    FROM recommendation_exposures
    WHERE profile_id = ${profile}
      AND presented_at >= now() - interval '180 days'
      AND surface IN ('shelf_discover_your_next_favorite', 'shelf_explore_another_side_of_your_taste')
    GROUP BY surface
  `);
  const evidence: Partial<Record<HomeShelfKey, HomeShelfEvidence>> = {};
  for (const row of result?.rows ?? []) {
    if (row.surface === 'shelf_discover_your_next_favorite') evidence.recommendations = row;
    if (row.surface === 'shelf_explore_another_side_of_your_taste') evidence.exploration = row;
  }
  return rankHomeShelves(evidence);
}
