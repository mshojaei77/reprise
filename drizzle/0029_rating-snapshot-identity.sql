ALTER TABLE "rating_import_snapshot_items" ADD COLUMN "identity_status" text;--> statement-breakpoint
ALTER TABLE "rating_import_snapshot_items" ADD CONSTRAINT "rating_import_snapshot_items_identity_status" CHECK ("rating_import_snapshot_items"."identity_status" IS NULL OR "rating_import_snapshot_items"."identity_status" IN ('matched', 'new', 'conflict'));--> statement-breakpoint
-- Older personal imports have source rows but no snapshot/source-state baseline.
-- Reconstruct a non-authoritative partial snapshot so future complete imports
-- can reconcile those known IMDb-owned ratings without inventing deletions.
WITH legacy_groups AS (
  SELECT
    profile_id,
    provider,
    count(*)::int AS source_rows,
    md5(string_agg(external_id || ':' || source_hash, E'\n' ORDER BY external_id)) AS digest
  FROM personal_rating_imports
  WHERE status = 'imported'
    AND media_id IS NOT NULL
    AND source_snapshot_id IS NULL
  GROUP BY profile_id, provider
)
INSERT INTO rating_import_snapshots (
  profile_id, provider, source_account, operation_id, import_mode, file_checksum,
  validation_status, reconciliation_status, summary, applied_at
)
SELECT
  profile_id,
  provider,
  'default',
  gen_random_uuid(),
  'partial',
  digest || md5('legacy-rating-import-baseline:' || digest),
  'validated',
  'applied',
  jsonb_build_object(
    'migrationBaseline', 'legacy-personal-rating-imports',
    'sourceRows', source_rows,
    'checksumKind', 'synthetic-record-set'
  ),
  now()
FROM legacy_groups;--> statement-breakpoint
UPDATE personal_rating_imports AS imported
SET source_snapshot_id = snapshot.id
FROM rating_import_snapshots AS snapshot
WHERE imported.status = 'imported'
  AND imported.media_id IS NOT NULL
  AND imported.source_snapshot_id IS NULL
  AND snapshot.profile_id = imported.profile_id
  AND snapshot.provider = imported.provider
  AND snapshot.source_account = 'default'
  AND snapshot.summary->>'migrationBaseline' = 'legacy-personal-rating-imports';--> statement-breakpoint
INSERT INTO rating_import_snapshot_items (
  snapshot_id, canonical_title_id, external_title_id, imported_rating,
  original_rating_date, source_provenance, identity_status
)
SELECT
  imported.source_snapshot_id, imported.media_id, imported.external_id,
  imported.personal_rating, imported.rated_at, imported.source_row, 'matched'
FROM personal_rating_imports AS imported
JOIN rating_import_snapshots AS snapshot ON snapshot.id = imported.source_snapshot_id
WHERE imported.status = 'imported'
  AND imported.media_id IS NOT NULL
  AND snapshot.summary->>'migrationBaseline' = 'legacy-personal-rating-imports'
ON CONFLICT (snapshot_id, external_title_id) DO NOTHING;--> statement-breakpoint
INSERT INTO rating_import_source_state (
  profile_id, provider, source_account, canonical_title_id, external_title_id,
  personal_rating, rated_at, source_snapshot_id, source_hash, source_provenance
)
SELECT
  imported.profile_id, imported.provider, 'default', imported.media_id, imported.external_id,
  imported.personal_rating, imported.rated_at, imported.source_snapshot_id,
  imported.source_hash, imported.source_row
FROM personal_rating_imports AS imported
JOIN rating_import_snapshots AS snapshot ON snapshot.id = imported.source_snapshot_id
WHERE imported.status = 'imported'
  AND imported.media_id IS NOT NULL
  AND snapshot.summary->>'migrationBaseline' = 'legacy-personal-rating-imports'
ON CONFLICT (profile_id, provider, source_account, canonical_title_id) DO NOTHING;--> statement-breakpoint
-- Keep persisted revisions aligned with projectInteractions(), which counts
-- effective rating events and effective undos of rating events.
WITH RECURSIVE rating_affecting(profile_id, media_id, id) AS (
  SELECT profile_id, media_id, id
  FROM interaction_events
  WHERE kind IN ('rating_submitted', 'rating_updated', 'rating_removed')
  UNION
  SELECT undo.profile_id, undo.media_id, undo.id
  FROM interaction_events AS undo
  JOIN rating_affecting AS target
    ON target.profile_id = undo.profile_id
   AND target.media_id = undo.media_id
   AND target.id = undo.reverts_event_id
  WHERE undo.kind = 'interaction_reverted'
),
revision_counts AS (
  SELECT event.profile_id, event.media_id, count(*)::int AS rating_revision
  FROM interaction_events AS event
  JOIN rating_affecting AS affected
    ON affected.profile_id = event.profile_id
   AND affected.media_id = event.media_id
   AND affected.id = event.id
  WHERE NOT EXISTS (
    SELECT 1
    FROM interaction_events AS reverted
    WHERE reverted.reverts_event_id = event.id
  )
    AND (
      event.kind IN ('rating_removed', 'interaction_reverted')
      OR (
        event.kind IN ('rating_submitted', 'rating_updated')
        AND jsonb_typeof(event.context->'rating') = 'number'
        AND (event.context->>'rating')::numeric BETWEEN 1 AND 10
      )
    )
  GROUP BY event.profile_id, event.media_id
)
UPDATE interaction_state AS state
SET rating_revision = COALESCE(revisions.rating_revision, 0)
FROM (
  SELECT state_row.profile_id, state_row.media_id, revision_counts.rating_revision
  FROM interaction_state AS state_row
  LEFT JOIN revision_counts
    ON revision_counts.profile_id = state_row.profile_id
   AND revision_counts.media_id = state_row.media_id
) AS revisions
WHERE state.profile_id = revisions.profile_id
  AND state.media_id = revisions.media_id;
