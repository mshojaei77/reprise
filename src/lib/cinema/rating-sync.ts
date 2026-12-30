import 'server-only';

import { and, desc, eq, isNotNull, or, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import {
  interactionState, media, mediaIdentifiers, mediaProviderMetadata, personalRatingImports,
  ratingImportSnapshots, ratingImportSourceState, ratingSyncAcknowledgements,
} from '@/lib/db/schema';
import { classifyRatingSync, type SyncClassification } from '@/lib/imdb/reconciliation';
import { ratingSyncProvenance } from './rating-sync-provenance';

export type ImdbSyncRow = {
  titleId: string | null;
  title: string;
  year: number | null;
  kind: 'movie' | 'series' | 'season' | 'episode' | null;
  sourceType: string | null;
  artwork: string | null;
  imdbTitleId: string | null;
  baselineRating: number | null;
  baselineKnown: boolean;
  currentRating: number | null;
  currentSource: string | null;
  ratingUpdatedAt: Date | null;
  ratingRevision: number;
  viewingStatus: 'started' | 'paused' | 'finished' | 'abandoned' | null;
  classification: SyncClassification;
  desiredAction: 'ADD_RATING' | 'UPDATE_RATING' | 'REMOVE_RATING' | null;
  acknowledgedAt: Date | null;
  acknowledgmentStatus: 'awaiting_verification' | 'verified' | 'discrepancy' | null;
  acknowledgementCurrent: boolean;
};

export async function imdbSyncRows(profile?: string): Promise<{
  rows: ImdbSyncRow[];
  latestCompleteImportAt: Date | null;
}> {
  const db = getDatabase();
  if (!db || !profile) return { rows: [], latestCompleteImportAt: null };
  const [latestComplete] = await db.select({
    id: ratingImportSnapshots.id,
    appliedAt: ratingImportSnapshots.appliedAt,
  }).from(ratingImportSnapshots).where(and(
    eq(ratingImportSnapshots.profileId, profile),
    eq(ratingImportSnapshots.provider, 'imdb'),
    eq(ratingImportSnapshots.sourceAccount, 'default'),
    eq(ratingImportSnapshots.importMode, 'complete'),
    eq(ratingImportSnapshots.reconciliationStatus, 'applied'),
  )).orderBy(desc(ratingImportSnapshots.appliedAt)).limit(1);

  const records = await db.select({
    titleId: media.id,
    title: media.title,
    year: media.releaseYear,
    kind: media.kind,
    sourceType: media.sourceType,
    artwork: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
    currentRating: interactionState.rating,
    currentSource: interactionState.ratingSource,
    ratingUpdatedAt: interactionState.ratingUpdatedAt,
    latestRatingEventSource: sql<string | null>`(
      SELECT event.source FROM interaction_events event
      WHERE event.profile_id = ${profile} AND event.media_id = ${media.id}
        AND event.kind IN ('rating_submitted', 'rating_updated', 'rating_removed')
        AND NOT EXISTS (SELECT 1 FROM interaction_events undo WHERE undo.reverts_event_id = event.id)
      ORDER BY event.sequence DESC LIMIT 1
    )`,
    latestRatingEventAt: sql<Date | null>`(
      SELECT event.recorded_at FROM interaction_events event
      WHERE event.profile_id = ${profile} AND event.media_id = ${media.id}
        AND event.kind IN ('rating_submitted', 'rating_updated', 'rating_removed')
        AND NOT EXISTS (SELECT 1 FROM interaction_events undo WHERE undo.reverts_event_id = event.id)
      ORDER BY event.sequence DESC LIMIT 1
    )`,
    ratingRevision: interactionState.ratingRevision,
    viewingStatus: interactionState.viewingStatus,
    baselineRating: ratingImportSourceState.personalRating,
    sourceExternalId: ratingImportSourceState.externalTitleId,
    imdbTitleId: mediaIdentifiers.externalId,
    ackDesiredRating: ratingSyncAcknowledgements.desiredRating,
    ackRevision: ratingSyncAcknowledgements.acknowledgedRatingRevision,
    ackAt: ratingSyncAcknowledgements.acknowledgedAt,
    ackStatus: ratingSyncAcknowledgements.verificationStatus,
  }).from(media)
    .leftJoin(interactionState, and(
      eq(interactionState.profileId, profile),
      eq(interactionState.mediaId, media.id),
    ))
    .leftJoin(ratingImportSourceState, and(
      eq(ratingImportSourceState.profileId, profile),
      eq(ratingImportSourceState.provider, 'imdb'),
      eq(ratingImportSourceState.sourceAccount, 'default'),
      eq(ratingImportSourceState.canonicalTitleId, media.id),
    ))
    .leftJoin(ratingSyncAcknowledgements, and(
      eq(ratingSyncAcknowledgements.profileId, profile),
      eq(ratingSyncAcknowledgements.mediaId, media.id),
      eq(ratingSyncAcknowledgements.destinationSource, 'imdb'),
    ))
    .leftJoin(mediaIdentifiers, and(
      eq(mediaIdentifiers.mediaId, media.id),
      eq(mediaIdentifiers.provider, 'imdb'),
    ))
    .leftJoin(mediaProviderMetadata, and(
      eq(mediaProviderMetadata.mediaId, media.id),
      eq(mediaProviderMetadata.provider, 'tmdb'),
    ))
    .where(or(
      isNotNull(mediaIdentifiers.mediaId),
      isNotNull(ratingImportSourceState.canonicalTitleId),
      isNotNull(ratingSyncAcknowledgements.mediaId),
    ));

  const rows: ImdbSyncRow[] = records.flatMap(record => {
    const hasSourceBaseline = record.baselineRating !== null;
    const baselineKnown = hasSourceBaseline || Boolean(latestComplete);
    const imdbTitleId = record.imdbTitleId ?? record.sourceExternalId ?? null;
    const classification = classifyRatingSync({
      baselineKnown,
      baselineRating: record.baselineRating ?? null,
      currentRating: record.currentRating ?? null,
      currentRevision: record.ratingRevision ?? 0,
      imdbTitleId,
      acknowledgement: record.ackStatus && record.ackRevision !== null ? {
        desiredRating: record.ackDesiredRating ?? null,
        acknowledgedRevision: record.ackRevision,
        verificationStatus: record.ackStatus,
      } : null,
    });
    const provenance = ratingSyncProvenance({
      currentRating: record.currentRating ?? null,
      currentSource: record.currentSource,
      currentUpdatedAt: record.ratingUpdatedAt,
      latestRatingEventSource: record.latestRatingEventSource,
      latestRatingEventAt: record.latestRatingEventAt,
    });
    const ratingChanged = baselineKnown && record.baselineRating !== (record.currentRating ?? null);
    if (classification === 'synced' && !record.ackAt) return [];
    return [{
      titleId: record.titleId,
      title: record.title,
      year: record.year,
      kind: record.kind,
      sourceType: record.sourceType,
      artwork: record.artwork,
      imdbTitleId,
      baselineRating: record.baselineRating ?? null,
      baselineKnown,
      currentRating: record.currentRating ?? null,
      currentSource: provenance.source,
      ratingUpdatedAt: provenance.changedAt,
      ratingRevision: record.ratingRevision ?? 0,
      viewingStatus: record.viewingStatus,
      classification,
      desiredAction: ratingChanged
        ? record.currentRating == null ? 'REMOVE_RATING' : record.baselineRating == null ? 'ADD_RATING' : 'UPDATE_RATING'
        : null,
      acknowledgedAt: record.ackAt,
      acknowledgmentStatus: record.ackStatus,
      acknowledgementCurrent: record.ackRevision === (record.ratingRevision ?? 0) &&
        record.ackDesiredRating === (record.currentRating ?? null),
    } satisfies ImdbSyncRow];
  });

  const unresolved = await db.select({
    externalTitleId: personalRatingImports.externalId,
    title: sql<string>`${personalRatingImports.sourceRow}->>'Title'`,
    rating: personalRatingImports.personalRating,
    ratedAt: personalRatingImports.ratedAt,
    year: sql<number | null>`null::int`,
  }).from(personalRatingImports).where(and(
    eq(personalRatingImports.profileId, profile),
    eq(personalRatingImports.provider, 'imdb'),
    eq(personalRatingImports.status, 'identity_conflict'),
  ));
  for (const record of unresolved) rows.push({
    titleId: null,
    title: record.title || record.externalTitleId,
    year: record.year,
    kind: null,
    sourceType: null,
    artwork: null,
    imdbTitleId: /^tt\d{7,10}$/.test(record.externalTitleId) ? record.externalTitleId : null,
    baselineRating: record.rating,
    baselineKnown: true,
    currentRating: null,
    currentSource: 'imdb-import',
    ratingUpdatedAt: null,
    ratingRevision: 0,
    viewingStatus: null,
    classification: 'identity-unresolved',
    desiredAction: null,
    acknowledgedAt: null,
    acknowledgmentStatus: null,
    acknowledgementCurrent: false,
  });
  rows.sort((a, b) => a.title.localeCompare(b.title) || (a.titleId ?? '').localeCompare(b.titleId ?? ''));
  return { rows, latestCompleteImportAt: latestComplete?.appliedAt ?? null };
}

export async function imdbSyncPendingCount(profile?: string) {
  const db = getDatabase();
  if (!db || !profile) return 0;
  const [latestComplete] = await db.select({ id: ratingImportSnapshots.id })
    .from(ratingImportSnapshots).where(and(
      eq(ratingImportSnapshots.profileId, profile),
      eq(ratingImportSnapshots.provider, 'imdb'),
      eq(ratingImportSnapshots.sourceAccount, 'default'),
      eq(ratingImportSnapshots.importMode, 'complete'),
      eq(ratingImportSnapshots.reconciliationStatus, 'applied'),
    )).orderBy(desc(ratingImportSnapshots.appliedAt)).limit(1);
  const [sourceDiff] = await db.select({
    count: sql<number>`count(*)::int`,
  }).from(ratingImportSourceState).leftJoin(interactionState, and(
    eq(interactionState.profileId, profile),
    eq(interactionState.mediaId, ratingImportSourceState.canonicalTitleId),
  )).where(and(
    eq(ratingImportSourceState.profileId, profile),
    eq(ratingImportSourceState.provider, 'imdb'),
    eq(ratingImportSourceState.sourceAccount, 'default'),
    sql`${interactionState.rating} IS DISTINCT FROM ${ratingImportSourceState.personalRating}`,
  ));
  if (!latestComplete) return sourceDiff?.count ?? 0;
  const [localAdditions] = await db.select({
    count: sql<number>`count(*)::int`,
  }).from(interactionState).leftJoin(ratingImportSourceState, and(
    eq(ratingImportSourceState.profileId, profile),
    eq(ratingImportSourceState.provider, 'imdb'),
    eq(ratingImportSourceState.sourceAccount, 'default'),
    eq(ratingImportSourceState.canonicalTitleId, interactionState.mediaId),
  )).where(and(
    eq(interactionState.profileId, profile),
    isNotNull(interactionState.rating),
    sql`${ratingImportSourceState.canonicalTitleId} IS NULL`,
  ));
  return (sourceDiff?.count ?? 0) + (localAdditions?.count ?? 0);
}
