import { sql } from 'drizzle-orm';
import {
  boolean, check, date, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey,
  real, text, timestamp, unique, uuid, vector,
} from 'drizzle-orm/pg-core';
import type { ArtworkJobState } from '../media/artwork-recovery';

export const mediaKind = pgEnum('media_kind', ['movie', 'series', 'season', 'episode']);
export const interactionKind = pgEnum('interaction_kind', [
  'favorite_added', 'favorite_removed', 'rating_submitted', 'rating_updated', 'rating_removed',
  'watchlist_added', 'watchlist_removed', 'watch_started', 'watch_completed',
  'rewatch_started', 'rewatch_completed', 'not_interested', 'interest_restored',
  'item_hidden', 'item_unhidden', 'recommendation_impression', 'recommendation_opened',
  'rewatch_intent_submitted', 'rewatch_intent_removed', 'interaction_reverted',
  'liked', 'like_removed', 'would_recommend', 'recommendation_intent_removed', 'watch_abandoned',
  'watch_date_unknown', 'taste_signal_excluded', 'taste_signal_included',
  'recommendation_snoozed', 'recommendation_snooze_cleared',
  'watch_status_removed', 'watch_paused', 'episode_completed',
]);

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  tastePreferencesReviewedAt: timestamp('taste_preferences_reviewed_at', { withTimezone: true }),
});

export const tastePreferences = pgTable('taste_preferences', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  dimension: text('dimension').$type<'genre' | 'subgenre' | 'theme' | 'combination' | 'mediaType' | 'language' | 'era' | 'creator'>().notNull(),
  value: text('value').notNull(),
  state: text('state').$type<'strong' | 'interested' | 'neutral' | 'less' | 'excluded'>().notNull(),
  horizon: text('horizon').$type<'long_term' | 'aspirational' | 'temporary'>().notNull().default('long_term'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.dimension, table.value] }),
  check('taste_preferences_dimension', sql`${table.dimension} IN ('genre', 'subgenre', 'theme', 'combination', 'mediaType', 'language', 'era', 'creator')`),
  check('taste_preferences_value_not_empty', sql`length(trim(${table.value})) BETWEEN 1 AND 120`),
  check('taste_preferences_state', sql`${table.state} IN ('strong', 'interested', 'neutral', 'less', 'excluded')`),
  check('taste_preferences_horizon', sql`${table.horizon} IN ('long_term', 'aspirational', 'temporary')`),
  check('taste_preferences_expiry', sql`(${table.horizon} = 'long_term') = (${table.expiresAt} IS NULL)`),
  index('taste_preferences_profile_state').on(table.profileId, table.state),
]);

export const localAccounts = pgTable('local_accounts', {
  username: text('username').primaryKey(),
  profileId: uuid('profile_id').notNull().unique().references(() => profiles.id, { onDelete: 'cascade' }),
  passwordHash: text('password_hash').notNull(),
});

export const localSessions = pgTable('local_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (table) => [index('local_sessions_profile_expiry').on(table.profileId, table.expiresAt)]);

export const media = pgTable('media', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: mediaKind('kind').notNull(),
  parentId: uuid('parent_id'),
  parentKind: mediaKind('parent_kind'),
  ordinal: integer('ordinal'),
  title: text('title').notNull(),
  overview: text('overview'),
  releaseDate: date('release_date'),
  runtimeMinutes: integer('runtime_minutes'),
  releaseYear: integer('release_year'),
  originalTitle: text('original_title'),
  sourceType: text('source_type'),
  imdbRatingSnapshot: real('imdb_rating_snapshot'),
  imdbVotesSnapshot: integer('imdb_votes_snapshot'),
  imdbUrl: text('imdb_url'),
  language: text('language'),
  genres: text('genres').array(),
  directors: text('directors').array(),
  actors: text('actors').array(),
  themes: text('themes').array(),
  moods: text('moods').array(),
  communityRating: real('community_rating'),
  communityVotes: integer('community_votes'),
  communityRatingProvider: text('community_rating_provider'),
}, (table) => [
  unique('media_id_kind_key').on(table.id, table.kind),
  unique('media_parent_ordinal_key').on(table.parentId, table.ordinal),
  foreignKey({
    columns: [table.parentId, table.parentKind],
    foreignColumns: [table.id, table.kind],
  }),
  check('media_runtime_positive', sql`${table.runtimeMinutes} > 0`),
  check('media_release_year_range', sql`${table.releaseYear} BETWEEN 1870 AND 9999`),
  check('media_imdb_rating_range', sql`${table.imdbRatingSnapshot} BETWEEN 0 AND 10`),
  check('media_imdb_votes_nonnegative', sql`${table.imdbVotesSnapshot} >= 0`),
  check('media_community_rating_range', sql`${table.communityRating} BETWEEN 0 AND 10`),
  check('media_community_votes_nonnegative', sql`${table.communityVotes} >= 0`),
  check('media_hierarchy', sql`
    (${table.kind} IN ('movie', 'series') AND ${table.parentId} IS NULL
      AND ${table.parentKind} IS NULL AND ${table.ordinal} IS NULL)
    OR (${table.kind} = 'season' AND ${table.parentId} IS NOT NULL
      AND ${table.parentKind} IS NOT NULL AND ${table.parentKind} = 'series'
      AND ${table.ordinal} IS NOT NULL AND ${table.ordinal} >= 0)
    OR (${table.kind} = 'episode' AND ${table.parentId} IS NOT NULL
      AND ${table.parentKind} IS NOT NULL AND ${table.parentKind} = 'season'
      AND ${table.ordinal} IS NOT NULL AND ${table.ordinal} >= 1)
    OR (${table.kind} = 'episode' AND ${table.parentId} IS NULL
      AND ${table.parentKind} IS NULL AND ${table.ordinal} IS NULL
      AND ${table.sourceType} = 'TV Episode')
  `),
]);

export const mediaIdentifiers = pgTable('media_identifiers', {
  mediaId: uuid('media_id').notNull(),
  kind: mediaKind('kind').notNull(),
  provider: text('provider').notNull(),
  externalId: text('external_id').notNull(),
}, (table) => [
  unique('media_identifier_external_key').on(table.provider, table.kind, table.externalId),
  unique('media_identifier_provider_key').on(table.mediaId, table.provider),
  foreignKey({
    columns: [table.mediaId, table.kind],
    foreignColumns: [media.id, media.kind],
  }).onDelete('cascade'),
]);

export const mediaEmbeddings = pgTable('media_embeddings', {
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  modelRevision: text('model_revision').notNull(),
  sourceText: text('source_text').notNull(),
  embedding: vector('embedding', { dimensions: 384 }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.mediaId, table.modelRevision] }),
  index('media_embeddings_cosine').using('hnsw', table.embedding.op('vector_cosine_ops')),
]);

export const interactionEvents = pgTable('interaction_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  sequence: integer('sequence').generatedAlwaysAsIdentity().notNull().unique(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id),
  kind: interactionKind('kind').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  source: text('source').notNull(),
  context: jsonb('context').$type<Record<string, unknown>>().notNull().default({}),
  idempotencyKey: uuid('idempotency_key').notNull(),
  schemaVersion: integer('schema_version').notNull().default(1),
  revertsEventId: uuid('reverts_event_id'),
}, (table) => [
  unique('interaction_events_profile_idempotency_key').on(table.profileId, table.idempotencyKey),
  unique('interaction_events_profile_media_id_key').on(table.profileId, table.mediaId, table.id),
  unique('interaction_events_revert_once').on(table.revertsEventId),
  foreignKey({
    columns: [table.profileId, table.mediaId, table.revertsEventId],
    foreignColumns: [table.profileId, table.mediaId, table.id],
  }),
  check('interaction_events_revert_target', sql`
    (${table.kind} = 'interaction_reverted') = (${table.revertsEventId} IS NOT NULL)
    AND ${table.revertsEventId} IS DISTINCT FROM ${table.id}
  `),
  check('interaction_events_rating', sql`
    CASE WHEN ${table.kind} IN ('rating_submitted', 'rating_updated')
      THEN CASE WHEN jsonb_typeof(${table.context}->'rating') = 'number'
        THEN (${table.context}->>'rating')::numeric BETWEEN 1 AND 10 ELSE false END
      ELSE true END
  `),
  index('interaction_events_profile_media_sequence').on(table.profileId, table.mediaId, table.sequence),
]);

export const interactionState = pgTable('interaction_state', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id),
  favorite: boolean('favorite').notNull(),
  liked: boolean('liked').notNull().default(false),
  rating: real('rating'),
  ratedAt: timestamp('rated_at', { withTimezone: true }),
  ratingSource: text('rating_source'),
  ratingUpdatedAt: timestamp('rating_updated_at', { withTimezone: true }),
  ratingRevision: integer('rating_revision').notNull().default(0),
  watchlisted: boolean('watchlisted').notNull(),
  notInterested: boolean('not_interested').notNull(),
  hidden: boolean('hidden').notNull(),
  tasteExcluded: boolean('taste_excluded').notNull().default(false),
  snoozedUntil: timestamp('snoozed_until', { withTimezone: true }),
  wantsToRewatch: boolean('wants_to_rewatch').notNull(),
  wouldRecommend: boolean('would_recommend').notNull().default(false),
  viewingStatus: text('viewing_status').$type<'started' | 'paused' | 'finished' | 'abandoned'>(),
  watchCount: integer('watch_count').notNull(),
  rewatchCount: integer('rewatch_count').notNull(),
  unknownDateWatchCount: integer('unknown_date_watch_count').notNull().default(0),
  lastWatchedAt: timestamp('last_watched_at', { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.mediaId] }),
  check('interaction_state_rating_range', sql`${table.rating} IS NULL OR ${table.rating} BETWEEN 1 AND 10`),
  check('interaction_state_finished_requires_rating', sql`${table.viewingStatus} IS DISTINCT FROM 'finished' OR ${table.rating} IS NOT NULL`),
]);

export const recommendationSnapshots = pgTable('recommendation_snapshots', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  modelRevision: text('model_revision').notNull(),
  profileRevision: text('profile_revision').notNull(),
  payload: jsonb('payload').$type<unknown>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.kind] }),
  check('recommendation_snapshots_kind', sql`${table.kind} ~ '^[a-z0-9_-]{1,48}$'`),
]);

export const recommendationExposures = pgTable('recommendation_exposures', {
  id: uuid('id').primaryKey().defaultRandom(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  impressionKey: uuid('impression_key').notNull(),
  surface: text('surface').notNull(),
  source: text('source').notNull().default('personalized'),
  position: integer('position').notNull(),
  reason: text('reason').notNull().default(''),
  modelRevision: text('model_revision').notNull(),
  presentedAt: timestamp('presented_at', { withTimezone: true }).notNull().defaultNow(),
  openedAt: timestamp('opened_at', { withTimezone: true }),
}, (table) => [
  unique('recommendation_exposures_profile_impression_key').on(table.profileId, table.impressionKey),
  check('recommendation_exposures_surface_length', sql`length(trim(${table.surface})) BETWEEN 1 AND 80`),
  check('recommendation_exposures_source_length', sql`length(trim(${table.source})) BETWEEN 1 AND 80`),
  check('recommendation_exposures_position_range', sql`${table.position} BETWEEN 0 AND 500`),
  check('recommendation_exposures_reason_length', sql`length(${table.reason}) <= 500`),
  index('recommendation_exposures_profile_time').on(table.profileId, table.presentedAt),
  index('recommendation_exposures_profile_media_time').on(table.profileId, table.mediaId, table.presentedAt),
]);

export const personalHistoryImports = pgTable('personal_history_imports', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  decision: text('decision').$type<'reviewing' | 'confirmed_unknown_dates' | 'ratings_only'>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.provider] }),
  check('personal_history_imports_provider_not_empty', sql`length(trim(${table.provider})) > 0`),
  check('personal_history_imports_decision', sql`${table.decision} IN ('reviewing', 'confirmed_unknown_dates', 'ratings_only')`),
]);

export const ratingImportSnapshots = pgTable('rating_import_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  sourceAccount: text('source_account').notNull().default('default'),
  operationId: uuid('operation_id').notNull(),
  importMode: text('import_mode').$type<'complete' | 'partial'>().notNull(),
  exactMirrorLocalOnly: boolean('exact_mirror_local_only').notNull().default(false),
  fileChecksum: text('file_checksum').notNull(),
  sourceExportDate: date('source_export_date'),
  validationStatus: text('validation_status').$type<'validated' | 'failed'>().notNull(),
  reconciliationStatus: text('reconciliation_status')
    .$type<'previewed' | 'applied' | 'failed' | 'cancelled'>().notNull(),
  summary: jsonb('summary').$type<Record<string, number | string | boolean>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  appliedAt: timestamp('applied_at', { withTimezone: true }),
}, (table) => [
  unique('rating_import_snapshots_operation_key')
    .on(table.profileId, table.provider, table.sourceAccount, table.operationId),
  check('rating_import_snapshots_provider', sql`length(trim(${table.provider})) BETWEEN 1 AND 80`),
  check('rating_import_snapshots_account', sql`length(trim(${table.sourceAccount})) BETWEEN 1 AND 160`),
  check('rating_import_snapshots_mode', sql`${table.importMode} IN ('complete', 'partial')`),
  check('rating_import_snapshots_checksum', sql`length(${table.fileChecksum}) = 64`),
  check('rating_import_snapshots_validation', sql`${table.validationStatus} IN ('validated', 'failed')`),
  check('rating_import_snapshots_status', sql`${table.reconciliationStatus} IN ('previewed', 'applied', 'failed', 'cancelled')`),
  index('rating_import_snapshots_profile_source_time')
    .on(table.profileId, table.provider, table.sourceAccount, table.createdAt),
]);

export const ratingImportSnapshotItems = pgTable('rating_import_snapshot_items', {
  snapshotId: uuid('snapshot_id').notNull().references(() => ratingImportSnapshots.id, { onDelete: 'cascade' }),
  canonicalTitleId: uuid('canonical_title_id').references(() => media.id, { onDelete: 'set null' }),
  externalTitleId: text('external_title_id').notNull(),
  importedRating: real('imported_rating').notNull(),
  originalRatingDate: date('original_rating_date'),
  sourceProvenance: jsonb('source_provenance').$type<Record<string, unknown>>().notNull().default({}),
  identityStatus: text('identity_status').$type<'matched' | 'new' | 'conflict'>(),
}, (table) => [
  primaryKey({ columns: [table.snapshotId, table.externalTitleId] }),
  check('rating_import_snapshot_items_rating', sql`${table.importedRating} BETWEEN 1 AND 10`),
  check('rating_import_snapshot_items_external_id', sql`length(trim(${table.externalTitleId})) BETWEEN 1 AND 160`),
  check('rating_import_snapshot_items_identity_status',
    sql`${table.identityStatus} IS NULL OR ${table.identityStatus} IN ('matched', 'new', 'conflict')`),
  index('rating_import_snapshot_items_canonical_title').on(table.canonicalTitleId, table.snapshotId),
]);

export const ratingImportSourceState = pgTable('rating_import_source_state', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  sourceAccount: text('source_account').notNull().default('default'),
  canonicalTitleId: uuid('canonical_title_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  externalTitleId: text('external_title_id').notNull(),
  personalRating: real('personal_rating').notNull(),
  ratedAt: date('rated_at'),
  sourceSnapshotId: uuid('source_snapshot_id').notNull()
    .references(() => ratingImportSnapshots.id, { onDelete: 'cascade' }),
  sourceHash: text('source_hash').notNull(),
  sourceProvenance: jsonb('source_provenance').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.provider, table.sourceAccount, table.canonicalTitleId] }),
  unique('rating_import_source_state_external_key')
    .on(table.profileId, table.provider, table.sourceAccount, table.externalTitleId),
  check('rating_import_source_state_provider', sql`length(trim(${table.provider})) BETWEEN 1 AND 80`),
  check('rating_import_source_state_account', sql`length(trim(${table.sourceAccount})) BETWEEN 1 AND 160`),
  check('rating_import_source_state_external_id', sql`length(trim(${table.externalTitleId})) BETWEEN 1 AND 160`),
  check('rating_import_source_state_rating', sql`${table.personalRating} BETWEEN 1 AND 10`),
  check('rating_import_source_state_hash', sql`length(${table.sourceHash}) = 64`),
  index('rating_import_source_state_profile_source')
    .on(table.profileId, table.provider, table.sourceAccount),
]);

export const personalRatingImports = pgTable('personal_rating_imports', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').references(() => media.id, { onDelete: 'set null' }),
  provider: text('provider').notNull(),
  externalId: text('external_id').notNull(),
  personalRating: real('personal_rating').notNull(),
  ratedAt: date('rated_at').notNull(),
  sourceRow: jsonb('source_row').$type<Record<string, string>>().notNull(),
  sourceHash: text('source_hash').notNull(),
  sourceSnapshotId: uuid('source_snapshot_id').references(() => ratingImportSnapshots.id, { onDelete: 'set null' }),
  status: text('status').$type<'imported' | 'manual_rating_preserved' | 'identity_conflict'>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.provider, table.externalId] }),
  unique('personal_rating_imports_profile_media_provider_key').on(table.profileId, table.mediaId, table.provider),
  check('personal_rating_imports_rating_range', sql`${table.personalRating} BETWEEN 1 AND 10`),
  check('personal_rating_imports_provider_not_empty', sql`length(trim(${table.provider})) > 0`),
  check('personal_rating_imports_external_id_not_empty', sql`length(trim(${table.externalId})) > 0`),
  check('personal_rating_imports_status', sql`${table.status} IN ('imported', 'manual_rating_preserved', 'identity_conflict')`),
  index('personal_rating_imports_profile_media').on(table.profileId, table.mediaId),
]);

export const personalRatingImportConflicts = pgTable('personal_rating_import_conflicts', {
  profileId: uuid('profile_id').notNull(),
  provider: text('provider').notNull(),
  externalId: text('external_id').notNull(),
  sourceHash: text('source_hash').notNull(),
  personalRating: real('personal_rating').notNull(),
  ratedAt: date('rated_at').notNull(),
  sourceRow: jsonb('source_row').$type<Record<string, string>>().notNull(),
  status: text('status').$type<'pending' | 'accepted' | 'kept_local'>().notNull().default('pending'),
  detectedAt: timestamp('detected_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.provider, table.externalId, table.sourceHash] }),
  foreignKey({
    name: 'personal_rating_import_conflicts_import_fk',
    columns: [table.profileId, table.provider, table.externalId],
    foreignColumns: [personalRatingImports.profileId, personalRatingImports.provider, personalRatingImports.externalId],
  }).onDelete('cascade'),
  check('personal_rating_import_conflicts_rating_range', sql`${table.personalRating} BETWEEN 1 AND 10`),
  check('personal_rating_import_conflicts_hash_length', sql`length(${table.sourceHash}) = 64`),
  check('personal_rating_import_conflicts_status', sql`${table.status} IN ('pending', 'accepted', 'kept_local')`),
  check('personal_rating_import_conflicts_resolution', sql`(${table.status} = 'pending') = (${table.resolvedAt} IS NULL)`),
  index('personal_rating_import_conflicts_review').on(table.profileId, table.status, table.detectedAt),
]);

export const ratingSyncAcknowledgements = pgTable('rating_sync_acknowledgements', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  destinationSource: text('destination_source').notNull(),
  desiredRating: real('desired_rating'),
  acknowledgedRatingRevision: integer('acknowledged_rating_revision').notNull(),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
  verificationStatus: text('verification_status')
    .$type<'awaiting_verification' | 'verified' | 'discrepancy'>().notNull().default('awaiting_verification'),
  verifiedSnapshotId: uuid('verified_snapshot_id').references(() => ratingImportSnapshots.id, { onDelete: 'set null' }),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.mediaId, table.destinationSource] }),
  check('rating_sync_acknowledgements_source', sql`length(trim(${table.destinationSource})) BETWEEN 1 AND 80`),
  check('rating_sync_acknowledgements_rating',
    sql`${table.desiredRating} IS NULL OR ${table.desiredRating} BETWEEN 1 AND 10`),
  check('rating_sync_acknowledgements_revision', sql`${table.acknowledgedRatingRevision} >= 0`),
  check('rating_sync_acknowledgements_status',
    sql`${table.verificationStatus} IN ('awaiting_verification', 'verified', 'discrepancy')`),
  index('rating_sync_acknowledgements_profile_source_status')
    .on(table.profileId, table.destinationSource, table.verificationStatus),
]);

export const personalHistoryConfirmationBatches = pgTable('personal_history_confirmation_batches', {
  id: uuid('id').primaryKey().defaultRandom(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  status: text('status').$type<'active' | 'reverted'>().notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  revertedAt: timestamp('reverted_at', { withTimezone: true }),
}, (table) => [
  unique('personal_history_confirmation_batches_identity_key').on(table.id, table.profileId, table.provider),
  check('personal_history_confirmation_batches_provider_not_empty', sql`length(trim(${table.provider})) > 0`),
  check('personal_history_confirmation_batches_status', sql`${table.status} IN ('active', 'reverted')`),
  check('personal_history_confirmation_batches_reverted_at', sql`
    (${table.status} = 'reverted') = (${table.revertedAt} IS NOT NULL)
  `),
  index('personal_history_confirmation_batches_profile').on(table.profileId, table.createdAt),
]);

export const personalHistoryImportDecisions = pgTable('personal_history_import_decisions', {
  profileId: uuid('profile_id').notNull(),
  provider: text('provider').notNull(),
  externalId: text('external_id').notNull(),
  mediaId: uuid('media_id').references(() => media.id, { onDelete: 'set null' }),
  decision: text('decision').$type<'reviewing' | 'confirmed_unknown_dates' | 'excluded'>().notNull().default('reviewing'),
  batchId: uuid('batch_id'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.provider, table.externalId] }),
  foreignKey({
    name: 'history_decisions_import_fk',
    columns: [table.profileId, table.provider, table.externalId],
    foreignColumns: [personalRatingImports.profileId, personalRatingImports.provider, personalRatingImports.externalId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'history_decisions_batch_fk',
    columns: [table.batchId, table.profileId, table.provider],
    foreignColumns: [
      personalHistoryConfirmationBatches.id,
      personalHistoryConfirmationBatches.profileId,
      personalHistoryConfirmationBatches.provider,
    ],
  }),
  check('personal_history_import_decisions_provider_not_empty', sql`length(trim(${table.provider})) > 0`),
  check('personal_history_import_decisions_external_id_not_empty', sql`length(trim(${table.externalId})) > 0`),
  check('personal_history_import_decisions_decision', sql`${table.decision} IN ('reviewing', 'confirmed_unknown_dates', 'excluded')`),
  check('personal_history_import_decisions_batch', sql`
    (${table.decision} = 'confirmed_unknown_dates') = (${table.batchId} IS NOT NULL)
  `),
  index('personal_history_import_decisions_review').on(table.profileId, table.provider, table.decision),
]);

export const personalHistoryConfirmationBatchItems = pgTable('personal_history_confirmation_batch_items', {
  batchId: uuid('batch_id').notNull(),
  profileId: uuid('profile_id').notNull(),
  provider: text('provider').notNull(),
  externalId: text('external_id').notNull(),
  mediaId: uuid('media_id').notNull(),
  eventId: uuid('event_id').notNull(),
}, (table) => [
  primaryKey({ columns: [table.batchId, table.externalId] }),
  foreignKey({
    name: 'history_batch_items_batch_fk',
    columns: [table.batchId, table.profileId, table.provider],
    foreignColumns: [
      personalHistoryConfirmationBatches.id,
      personalHistoryConfirmationBatches.profileId,
      personalHistoryConfirmationBatches.provider,
    ],
  }).onDelete('cascade'),
  foreignKey({
    name: 'history_batch_items_import_fk',
    columns: [table.profileId, table.provider, table.externalId],
    foreignColumns: [personalRatingImports.profileId, personalRatingImports.provider, personalRatingImports.externalId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'history_batch_items_event_fk',
    columns: [table.profileId, table.mediaId, table.eventId],
    foreignColumns: [interactionEvents.profileId, interactionEvents.mediaId, interactionEvents.id],
  }).onDelete('cascade'),
  index('personal_history_confirmation_batch_items_event').on(table.profileId, table.eventId),
]);

export const mediaProviderMetadata = pgTable('media_provider_metadata', {
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  status: text('status').$type<'pending' | 'complete' | 'partial' | 'not_found' | 'error'>().notNull().default('pending'),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  attemptCount: integer('attempt_count').notNull().default(0),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
  retryAfter: timestamp('retry_after', { withTimezone: true }),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }),
  lastError: text('last_error'),
}, (table) => [
  primaryKey({ columns: [table.mediaId, table.provider] }),
  check('media_provider_metadata_provider_not_empty', sql`length(trim(${table.provider})) > 0`),
  check('media_provider_metadata_status', sql`${table.status} IN ('pending', 'complete', 'partial', 'not_found', 'error')`),
  check('media_provider_metadata_attempts_nonnegative', sql`${table.attemptCount} >= 0`),
  index('media_provider_metadata_due').on(table.provider, table.status, table.retryAfter),
]);

export const collectionFolders = pgTable('collection_folders', {
  id: uuid('id').primaryKey().defaultRandom(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  position: integer('position').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('collection_folders_profile_name').on(table.profileId, table.name),
  check('collection_folders_name_length', sql`length(trim(${table.name})) BETWEEN 1 AND 80`),
  check('collection_folders_position_nonnegative', sql`${table.position} >= 0`),
  index('collection_folders_profile_position').on(table.profileId, table.position),
]);

export const collections = pgTable('collections', {
  id: uuid('id').primaryKey().defaultRandom(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  folderId: uuid('folder_id').references(() => collectionFolders.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  collectionType: text('collection_type').$type<'manual' | 'smart' | 'mix'>().notNull().default('manual'),
  smartPrompt: text('smart_prompt'),
  smartSpec: jsonb('smart_spec').$type<SmartCollectionSpec | null>(),
  refreshPolicy: text('refresh_policy').$type<'manual' | 'daily' | 'weekly'>().notNull().default('manual'),
  frozen: boolean('frozen').notNull().default(false),
  pinned: boolean('pinned').notNull().default(false),
  archived: boolean('archived').notNull().default(false),
  lastRefreshedAt: timestamp('last_refreshed_at', { withTimezone: true }),
}, (table) => [
  index('collections_profile').on(table.profileId),
  index('collections_profile_type').on(table.profileId, table.collectionType),
  index('collections_profile_folder').on(table.profileId, table.folderId),
  check('collections_type', sql`${table.collectionType} IN ('manual', 'smart', 'mix')`),
  check('collections_refresh_policy', sql`${table.refreshPolicy} IN ('manual', 'daily', 'weekly')`),
  check('collections_smart_prompt_length', sql`${table.smartPrompt} IS NULL OR length(trim(${table.smartPrompt})) BETWEEN 1 AND 400`),
  check('collections_smart_definition', sql`
    (${table.collectionType} = 'manual' AND ${table.smartPrompt} IS NULL AND ${table.smartSpec} IS NULL)
    OR (${table.collectionType} IN ('smart', 'mix') AND ${table.smartPrompt} IS NOT NULL AND ${table.smartSpec} IS NOT NULL)
  `),
]);

export type SmartCollectionSpec = {
  version: 1;
  mode: 'smart' | 'story-mix';
  kind: '' | 'movie' | 'series' | 'anime';
  genres: string[];
  moods: string[];
  themes: string[];
  storyIds: string[];
  minutes: number | null;
  beforeYear: number | null;
  afterYear: number | null;
  seedMediaId: string | null;
  coverMediaId: string | null;
  unseen: boolean;
};

export const collectionItems = pgTable('collection_items', {
  collectionId: uuid('collection_id').notNull().references(() => collections.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id),
  position: integer('position').notNull(),
}, (table) => [primaryKey({ columns: [table.collectionId, table.mediaId] })]);

export const personalTopTen = pgTable('personal_top_ten', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.mediaId] }),
  unique('personal_top_ten_profile_position').on(table.profileId, table.position),
  check('personal_top_ten_position_range', sql`${table.position} BETWEEN 1 AND 10`),
  index('personal_top_ten_profile_position_idx').on(table.profileId, table.position),
]);

export const generatedCollectionExclusions = pgTable('generated_collection_exclusions', {
  collectionId: uuid('collection_id').notNull().references(() => collections.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.collectionId, table.mediaId] }),
  index('generated_collection_exclusions_media').on(table.mediaId, table.collectionId),
]);

export const creatorFollows = pgTable('creator_follows', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  role: text('role').$type<'actor' | 'director' | 'writer' | 'studio'>().notNull(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.role, table.nameKey] }),
  check('creator_follows_role', sql`${table.role} IN ('actor', 'director', 'writer', 'studio')`),
  check('creator_follows_name', sql`length(trim(${table.name})) BETWEEN 1 AND 120 AND length(trim(${table.nameKey})) BETWEEN 1 AND 120`),
  index('creator_follows_profile_role').on(table.profileId, table.role, table.nameKey),
]);

export const profileBlendInvites = pgTable('profile_blend_invites', {
  id: uuid('id').primaryKey().defaultRandom(),
  inviterProfileId: uuid('inviter_profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedByProfileId: uuid('accepted_by_profile_id').references(() => profiles.id, { onDelete: 'cascade' }),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('profile_blend_invites_code_hash').on(table.codeHash),
  check('profile_blend_invites_code_hash_length', sql`length(${table.codeHash}) = 64`),
  check('profile_blend_invites_two_party_acceptance', sql`
    (${table.acceptedByProfileId} IS NULL) = (${table.acceptedAt} IS NULL)
    AND ${table.acceptedByProfileId} IS DISTINCT FROM ${table.inviterProfileId}
  `),
  index('profile_blend_invites_inviter_expiry').on(table.inviterProfileId, table.expiresAt),
]);

export const profileBlends = pgTable('profile_blends', {
  id: uuid('id').primaryKey().defaultRandom(),
  profileAId: uuid('profile_a_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  profileBId: uuid('profile_b_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (table) => [
  unique('profile_blends_pair').on(table.profileAId, table.profileBId),
  check('profile_blends_distinct_profiles', sql`${table.profileAId} <> ${table.profileBId}`),
  index('profile_blends_profile_a_active').on(table.profileAId, table.revokedAt),
  index('profile_blends_profile_b_active').on(table.profileBId, table.revokedAt),
]);

export const movieNightVotes = pgTable('movie_night_votes', {
  blendId: uuid('blend_id').notNull().references(() => profileBlends.id, { onDelete: 'cascade' }),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  vote: text('vote').$type<'yes' | 'maybe' | 'veto'>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.blendId, table.profileId, table.mediaId] }),
  check('movie_night_votes_value', sql`${table.vote} IN ('yes', 'maybe', 'veto')`),
  index('movie_night_votes_blend_media').on(table.blendId, table.mediaId),
]);


export const artworkSelections = pgTable('artwork_selections', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  assetType: text('asset_type').notNull(),
  provider: text('provider').notNull(),
  sourceUrl: text('source_url').notNull(),
  attribution: text('attribution'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.profileId, table.mediaId, table.assetType] }),
  check('artwork_selections_type', sql`${table.assetType} IN ('poster', 'backdrop', 'logo')`),
  check('artwork_selections_provider', sql`${table.provider} IN ('tmdb', 'omdb', 'fanart')`),
  check('artwork_selections_source_length', sql`length(${table.sourceUrl}) BETWEEN 1 AND 2048`),
  index('artwork_selections_media_type').on(table.mediaId, table.assetType),
]);

export const artworkJobs = pgTable('artwork_jobs', {
  assetKey: text('asset_key').primaryKey(),
  sourceUrl: text('source_url').notNull(),
  provider: text('provider').notNull(),
  assetType: text('asset_type').notNull().default('unknown'),
  attribution: text('attribution'),
  mediaId: uuid('media_id').references(() => media.id, { onDelete: 'set null' }),
  status: text('status').$type<ArtworkJobState>().notNull().default('pending'),
  priority: integer('priority').notNull().default(50),
  attemptCount: integer('attempt_count').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
  availableAt: timestamp('available_at', { withTimezone: true }),
  contentHash: text('content_hash'),
  lastError: text('last_error'),
  repairId: uuid('repair_id'),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check('artwork_jobs_key_hash', sql`${table.assetKey} ~ '^[0-9a-f]{64}$'`),
  check('artwork_jobs_source_length', sql`length(${table.sourceUrl}) BETWEEN 1 AND 2048`),
  check('artwork_jobs_provider', sql`${table.provider} IN ('tmdb', 'omdb', 'fanart', 'tvmaze', 'trakt', 'mal')`),
  check('artwork_jobs_asset_type', sql`${table.assetType} IN ('poster', 'backdrop', 'portrait', 'logo', 'story', 'episode', 'unknown')`),
  check('artwork_jobs_status', sql`${table.status} IN ('not_requested', 'pending', 'downloading', 'available', 'temporarily_failed', 'provider_unavailable', 'not_found', 'corrupted', 'authentication_required', 'permission_required')`),
  check('artwork_jobs_priority_range', sql`${table.priority} BETWEEN 0 AND 1000`),
  check('artwork_jobs_attempts_nonnegative', sql`${table.attemptCount} >= 0`),
  index('artwork_jobs_due').on(table.status, table.nextAttemptAt, table.priority, table.requestedAt),
  index('artwork_jobs_provider_status').on(table.provider, table.status, table.nextAttemptAt),
  index('artwork_jobs_repair').on(table.repairId, table.status),
]);
