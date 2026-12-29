import 'server-only';
import { sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';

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
          AND state.rating >= 8 AND state.rated_at >= recent.presented_at
      ))::int AS successful,
      GREATEST(COUNT(*) - COUNT(DISTINCT media_id), 0)::int AS repeated
    FROM recent
  `);
  return result?.rows[0] ?? { impressions: 0, opened: 0, successful: 0, repeated: 0 };
}
