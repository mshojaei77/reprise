import { eq, inArray } from 'drizzle-orm';
import { activeProfile } from '@/lib/local-session';
import { getDatabase } from '@/lib/db/connection';
import {
  collectionFolders, collections, collectionItems, interactionEvents, interactionState, media, mediaIdentifiers,
  personalHistoryConfirmationBatchItems, personalHistoryConfirmationBatches, personalHistoryImportDecisions,
  personalHistoryImports, personalRatingImports, personalTopTen, profiles, tastePreferences,
} from '@/lib/db/schema';

export async function GET() {
  const profile = await activeProfile();
  const db = getDatabase();
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (!profile || !db) return new Response('Sign in to export your data.', { status: 401, headers });
  const data = await db.transaction(async tx => {
    const [profileSettings] = await tx.select({
      tastePreferencesReviewedAt: profiles.tastePreferencesReviewedAt,
    }).from(profiles).where(eq(profiles.id, profile));
    const events = await tx.select().from(interactionEvents).where(eq(interactionEvents.profileId, profile))
      .orderBy(interactionEvents.sequence);
    const state = await tx.select().from(interactionState).where(eq(interactionState.profileId, profile));
    const importedRatings = await tx.select().from(personalRatingImports)
      .where(eq(personalRatingImports.profileId, profile));
    const historyImports = await tx.select().from(personalHistoryImports)
      .where(eq(personalHistoryImports.profileId, profile));
    const historyDecisions = await tx.select().from(personalHistoryImportDecisions)
      .where(eq(personalHistoryImportDecisions.profileId, profile));
    const historyBatches = await tx.select().from(personalHistoryConfirmationBatches)
      .where(eq(personalHistoryConfirmationBatches.profileId, profile));
    const historyBatchItems = await tx.select().from(personalHistoryConfirmationBatchItems)
      .where(eq(personalHistoryConfirmationBatchItems.profileId, profile));
    const preferences = await tx.select().from(tastePreferences)
      .where(eq(tastePreferences.profileId, profile));
    const topTen = await tx.select().from(personalTopTen)
      .where(eq(personalTopTen.profileId, profile)).orderBy(personalTopTen.position);
    const folders = await tx.select().from(collectionFolders).where(eq(collectionFolders.profileId, profile))
      .orderBy(collectionFolders.position, collectionFolders.name);
    const lists = await tx.select({
      id: collections.id, name: collections.name, folderId: collections.folderId,
      collectionType: collections.collectionType, smartPrompt: collections.smartPrompt, smartSpec: collections.smartSpec,
      refreshPolicy: collections.refreshPolicy, frozen: collections.frozen, pinned: collections.pinned,
      archived: collections.archived, lastRefreshedAt: collections.lastRefreshedAt,
    }).from(collections).where(eq(collections.profileId, profile));
    const items = await tx.select({ collectionId: collectionItems.collectionId, mediaId: collectionItems.mediaId, position: collectionItems.position })
      .from(collectionItems).innerJoin(collections, eq(collectionItems.collectionId, collections.id))
      .where(eq(collections.profileId, profile)).orderBy(collectionItems.position);
    const ids = [...new Set([
      ...events.map(event => event.mediaId),
      ...state.map(item => item.mediaId),
      ...importedRatings.flatMap(item => item.mediaId ? [item.mediaId] : []),
      ...historyDecisions.flatMap(item => item.mediaId ? [item.mediaId] : []),
      ...items.map(item => item.mediaId),
      ...topTen.map(item => item.mediaId),
    ])];
    const titles = [];
    const identifiers = [];
    for (let offset = 0; offset < ids.length; offset += 1000) {
      const batch = ids.slice(offset, offset + 1000);
      titles.push(...await tx.select().from(media).where(inArray(media.id, batch)));
      identifiers.push(...await tx.select().from(mediaIdentifiers).where(inArray(mediaIdentifiers.mediaId, batch)));
    }
    return {
      events, state, importedRatings, historyImports, historyDecisions, historyBatches, historyBatchItems, preferences,
      tastePreferencesReviewedAt: profileSettings?.tastePreferencesReviewedAt ?? null, personalTopTen: topTen,
      collectionFolders: folders, collections: lists, collectionItems: items, titles, identifiers,
    };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  return Response.json({ version: 1, exportedAt: new Date().toISOString(), ...data }, {
    headers: { ...headers, 'Content-Disposition': 'attachment; filename="watchify-profile.json"' },
  });
}
