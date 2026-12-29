'use server';

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { appendInteractions, appendInteractionsInTransaction } from '@/lib/db/interactions';
import {
  artworkSelections, collections, collectionItems, creatorFollows, generatedCollectionExclusions,
  interactionEvents, media, personalHistoryConfirmationBatchItems,
  mediaIdentifiers, mediaProviderMetadata, personalHistoryConfirmationBatches, personalHistoryImportDecisions,
  profileBlendInvites, profileBlends, recommendationExposures,
  personalHistoryImports, personalRatingImports, profiles,
  tastePreferences,
} from '@/lib/db/schema';
import { activeProfile } from '@/lib/local-session';
import { normalizeArtworkSource } from '@/lib/media/artwork-source';
import { requestRecommendationRefresh } from './discovery';
import { titleFeatureFeedbackOptions } from './feature-feedback';
import { TASTE_PROFILE_VERSION } from './taste-model';
import { EMBEDDING_REVISION } from '@/lib/recommender-model';
import { catalogFacets, effectiveEvent, UUID, viewingKinds } from './catalog';
import { parseSmartWatchlistPrompt } from './smart-watchlist-parser';
import { refreshSmartWatchlist, resolveSmartWatchlistSeed } from './smart-watchlists';
import { creatorNameKey } from './creators';
import { weeklyDiscoveries as loadWeeklyDiscoveries } from './weekly-discoveries';
import {
  historyConfirmations, historyDecisionChanges, historyUndoItems, type HistoryImportDecision,
} from './history-import-state';

export type Feedback = { message: string; error?: boolean; undoEventId?: string; batchId?: string; shareCode?: string };
type EventInput = Parameters<typeof appendInteractions>[2][number];
type TastePreferenceInput = typeof tastePreferences.$inferInsert;
const preferenceDimensions = new Set(['genre', 'subgenre', 'theme', 'combination', 'mediaType', 'language', 'era', 'creator']);
const preferenceStates = new Set(['strong', 'interested', 'neutral', 'less', 'excluded']);
const preferenceHorizons = new Set(['long_term', 'aspirational', 'temporary']);
const signalEvents = {
  liked: ['liked', 'like_removed'],
  loved: ['favorite_added', 'favorite_removed'],
  wantsToRewatch: ['rewatch_intent_submitted', 'rewatch_intent_removed'],
  wouldRecommend: ['would_recommend', 'recommendation_intent_removed'],
  watchlist: ['watchlist_added', 'watchlist_removed'],
  interested: ['interest_restored', 'not_interested'],
  visible: ['item_unhidden', 'item_hidden'],
  tasteExcluded: ['taste_signal_excluded', 'taste_signal_included'],
  snooze: ['recommendation_snoozed', 'recommendation_snooze_cleared'],
} as const;

function field(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

function selectedImportIds(form: FormData) {
  return [...new Set(form.getAll('externalId')
    .filter((value): value is string => typeof value === 'string')
    .map(value => value.trim()).filter(Boolean))];
}

async function saveImportDecision(
  tx: Parameters<Parameters<NonNullable<ReturnType<typeof getDatabase>>['transaction']>[0]>[0],
  profileId: string,
  provider: string,
  decision: 'reviewing' | 'confirmed_unknown_dates' | 'ratings_only',
) {
  await tx.insert(personalHistoryImports).values({ profileId, provider, decision })
    .onConflictDoUpdate({
      target: [personalHistoryImports.profileId, personalHistoryImports.provider],
      set: { decision, updatedAt: new Date() },
    });
}

export async function reconcileHistoryImport(_: Feedback, form: FormData): Promise<Feedback> {
  return reconcileHistory(form, true);
}

export async function reviewHistoryCard(externalId: string, operation: 'confirm-selected' | 'exclude-selected' | 'restore-selected') {
  const form = new FormData();
  form.set('provider', 'imdb');
  form.set('externalId', externalId);
  form.set('operation', operation);
  return reconcileHistory(form, false);
}

async function reconcileHistory(form: FormData, refresh: boolean): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const operation = field(form, 'operation');
  const provider = field(form, 'provider');
  const selected = selectedImportIds(form);
  if (!profile || !db) return { message: 'Sign in to reconcile personal history.', error: true };
  if (!provider || provider.length > 80 ||
      !['confirm-all', 'confirm-selected', 'exclude-selected', 'restore-selected', 'ratings-only'].includes(operation)) {
    return { message: 'Choose a valid history-import action.', error: true };
  }
  if (selected.length > 100) return { message: 'Select at most 100 titles per operation.', error: true };
  if (operation.endsWith('-selected') && !selected.length) {
    return { message: 'Select at least one imported title.', error: true };
  }

  let recommendationsChanged = false;
  try {
    const result = await db.transaction(async tx => {
      const [ownedProfile] = await tx.select({ id: profiles.id }).from(profiles)
        .where(eq(profiles.id, profile)).for('update');
      if (!ownedProfile) throw new Error('Profile unavailable');
      await tx.insert(personalHistoryImports).values({ profileId: profile, provider, decision: 'reviewing' })
        .onConflictDoNothing();
      const imported = await tx.select({
        externalId: personalRatingImports.externalId,
        mediaId: personalRatingImports.mediaId,
      }).from(personalRatingImports).where(and(
        eq(personalRatingImports.profileId, profile),
        eq(personalRatingImports.provider, provider),
      )).orderBy(personalRatingImports.externalId).for('update');
      if (!imported.length) return { message: 'No matching personal ratings were found for this import.', error: true };

      const existingDecisions = await tx.select({
        externalId: personalHistoryImportDecisions.externalId,
        decision: personalHistoryImportDecisions.decision,
        batchId: personalHistoryImportDecisions.batchId,
      }).from(personalHistoryImportDecisions).where(and(
        eq(personalHistoryImportDecisions.profileId, profile),
        eq(personalHistoryImportDecisions.provider, provider),
      ));
      const decisionMap = new Map(existingDecisions.map(item => [item.externalId, item]));
      const entries = imported.map(item => ({
        ...item,
        decision: decisionMap.get(item.externalId)?.decision ?? 'reviewing' as HistoryImportDecision,
        batchId: decisionMap.get(item.externalId)?.batchId ?? null,
      }));

      if (operation === 'ratings-only') {
        await saveImportDecision(tx, profile, provider, 'ratings_only');
        return { message: 'Ratings remain ratings only; no viewing events were added.', error: false };
      }

      if (operation === 'confirm-all' || operation === 'confirm-selected') {
        if (operation === 'confirm-selected' && entries.some(item =>
          selected.includes(item.externalId) && item.mediaId === null)) {
          return { message: 'A selected title has no catalog match. Exclude it or resolve the catalog match before confirming.', error: true };
        }
        const candidates = historyConfirmations(entries, operation === 'confirm-selected' ? selected : undefined);
        if (candidates === null) return { message: 'One or more selected titles are not in this import.', error: true };
        if (!candidates.length) return { message: 'No selected titles are awaiting a viewing decision.', error: true };
        const batchId = randomUUID();
        const now = new Date();
        const [batch] = await tx.insert(personalHistoryConfirmationBatches).values({
          id: batchId, profileId: profile, provider,
        }).returning();
        const inputs: EventInput[] = candidates.map(item => ({
          mediaId: item.mediaId!,
          kind: 'watch_date_unknown',
          occurredAt: now,
          idempotencyKey: randomUUID(),
          source: 'history-import-confirmation',
          context: { provider, externalId: item.externalId, viewingDateKnown: false },
        }));
        const events = await appendInteractionsInTransaction(tx, profile, inputs);
        recommendationsChanged = true;
        await tx.insert(personalHistoryConfirmationBatchItems).values(candidates.map((item, index) => ({
          batchId: batch.id,
          profileId: profile,
          provider,
          externalId: item.externalId,
          mediaId: item.mediaId!,
          eventId: events[index].id,
        })));
        await tx.insert(personalHistoryImportDecisions).values(candidates.map(item => ({
          profileId: profile,
          provider,
          externalId: item.externalId,
          mediaId: item.mediaId,
          decision: 'confirmed_unknown_dates' as const,
          batchId: batch.id,
          updatedAt: now,
        }))).onConflictDoUpdate({
          target: [
            personalHistoryImportDecisions.profileId,
            personalHistoryImportDecisions.provider,
            personalHistoryImportDecisions.externalId,
          ],
          set: { decision: 'confirmed_unknown_dates', batchId: batch.id, updatedAt: now },
        });
        await saveImportDecision(tx, profile, provider,
          operation === 'confirm-all' ? 'confirmed_unknown_dates' : 'reviewing');
        return {
          message: `${candidates.length} title${candidates.length === 1 ? '' : 's'} confirmed as previously viewed with unknown dates. Ratings and rating dates were not changed.`,
          error: false,
          batchId,
        };
      }

      const targetDecision = operation === 'exclude-selected' ? 'excluded' : 'reviewing';
      const changed = historyDecisionChanges(entries, selected, targetDecision);
      if (changed === null) return { message: 'One or more selected titles are not in this import.', error: true };
      if (!changed.length) {
        return {
          message: operation === 'exclude-selected'
            ? 'Only titles still awaiting review can be excluded.'
            : 'Only excluded titles can be restored to review.',
          error: true,
        };
      }
      const now = new Date();
      for (const item of changed) {
        await tx.insert(personalHistoryImportDecisions).values({
          profileId: profile, provider, externalId: item.externalId, mediaId: item.mediaId,
          decision: targetDecision, batchId: null, updatedAt: now,
        }).onConflictDoUpdate({
          target: [
            personalHistoryImportDecisions.profileId,
            personalHistoryImportDecisions.provider,
            personalHistoryImportDecisions.externalId,
          ],
          set: { decision: targetDecision, batchId: null, updatedAt: now },
        });
      }
      await saveImportDecision(tx, profile, provider, 'reviewing');
      return {
        message: operation === 'exclude-selected'
          ? `${changed.length} title${changed.length === 1 ? '' : 's'} excluded from history confirmation.`
          : `${changed.length} title${changed.length === 1 ? '' : 's'} restored to review.`,
        error: false,
      };
    });
    if (recommendationsChanged) requestRecommendationRefresh(profile);
    if (refresh && !result.error) revalidatePath('/', 'layout');
    return result;
  } catch {
    return { message: 'The history import could not be updated. Refresh and try again.', error: true };
  }
}

export async function undoHistoryConfirmationBatch(_: Feedback, form: FormData): Promise<Feedback> {
  return undoHistoryBatch(form, true);
}

export async function undoHistoryCard(batchId: string) {
  const form = new FormData();
  form.set('batchId', batchId);
  return undoHistoryBatch(form, false);
}

async function undoHistoryBatch(form: FormData, refresh: boolean): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const batchId = field(form, 'batchId');
  if (!profile || !db || !UUID.test(batchId)) return { message: 'Confirmation batch unavailable.', error: true };

  try {
    const result = await db.transaction(async tx => {
      const [ownedProfile] = await tx.select({ id: profiles.id }).from(profiles)
        .where(eq(profiles.id, profile)).for('update');
      if (!ownedProfile) throw new Error('Profile unavailable');
      const [batch] = await tx.select().from(personalHistoryConfirmationBatches).where(and(
        eq(personalHistoryConfirmationBatches.id, batchId),
        eq(personalHistoryConfirmationBatches.profileId, profile),
        eq(personalHistoryConfirmationBatches.status, 'active'),
      )).for('update');
      if (!batch) return { message: 'This confirmation batch was already undone or is unavailable.', error: true };
      const batchItems = await tx.select().from(personalHistoryConfirmationBatchItems)
        .where(eq(personalHistoryConfirmationBatchItems.batchId, batch.id));
      const decisionRows = await tx.select({
        externalId: personalHistoryImportDecisions.externalId,
        decision: personalHistoryImportDecisions.decision,
        batchId: personalHistoryImportDecisions.batchId,
      }).from(personalHistoryImportDecisions).where(and(
        eq(personalHistoryImportDecisions.profileId, profile),
        eq(personalHistoryImportDecisions.provider, batch.provider),
        inArray(personalHistoryImportDecisions.externalId, batchItems.map(item => item.externalId)),
      ));
      const currentDecisions = new Map(decisionRows.map(item => [item.externalId, item]));
      const undoItems = historyUndoItems(batchItems, currentDecisions, batch.id);
      if (!batchItems.length || undoItems.length !== batchItems.length) {
        throw new Error('Confirmation batch state changed');
      }
      const now = new Date();
      await appendInteractionsInTransaction(tx, profile, undoItems.map(item => ({
        mediaId: item.mediaId,
        kind: 'interaction_reverted',
        occurredAt: now,
        idempotencyKey: randomUUID(),
        source: 'history-import-undo',
        context: { batchId: batch.id, viewingDateKnown: false },
        revertsEventId: item.eventId,
      })));
      await tx.update(personalHistoryImportDecisions).set({
        decision: 'reviewing', batchId: null, updatedAt: now,
      }).where(and(
        eq(personalHistoryImportDecisions.profileId, profile),
        eq(personalHistoryImportDecisions.provider, batch.provider),
        eq(personalHistoryImportDecisions.batchId, batch.id),
      ));
      await tx.update(personalHistoryConfirmationBatches).set({ status: 'reverted', revertedAt: now })
        .where(eq(personalHistoryConfirmationBatches.id, batch.id));
      await saveImportDecision(tx, profile, batch.provider, 'reviewing');
      return {
        message: `Confirmation batch undone for ${undoItems.length} title${undoItems.length === 1 ? '' : 's'}. Imported ratings remain unchanged.`,
        error: false,
      };
    });
    if (!result.error) requestRecommendationRefresh(profile);
    if (refresh && !result.error) revalidatePath('/', 'layout');
    return result;
  } catch {
    return { message: 'The confirmation batch could not be undone. Refresh and try again.', error: true };
  }
}

function viewDate(value: string) {
  if (!value) return new Date();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && date <= new Date() ? date : null;
}

export async function saveInteraction(_: Feedback, form: FormData): Promise<Feedback> {
  return persistInteraction(form, true);
}

export async function saveCardFeedback(id: string, name: string, value: string, operationId: string, operationTime: string): Promise<Feedback> {
  if ((!Object.hasOwn(signalEvents, name) && name !== 'alreadyWatched' && name !== 'rating') ||
      !UUID.test(operationId) || !Number.isFinite(Date.parse(operationTime))) {
    return { message: 'Choose a valid quick action.', error: true };
  }
  const form = new FormData();
  form.set('mediaId', id);
  form.set(name, value);
  form.set('operationId', operationId);
  form.set('operationTime', operationTime);
  return persistInteraction(form, false);
}

async function persistInteraction(form: FormData, refresh: boolean): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  if (!profile || !db) return { message: 'Sign in to save changes.', error: true };
  const mediaId = field(form, 'mediaId');
  const occurredAt = viewDate(field(form, 'date'));
  const rating = field(form, 'rating');
  const note = field(form, 'note');
  const viewing = field(form, 'viewing');
  const alreadyWatched = field(form, 'alreadyWatched');
  const feedback = refresh ? field(form, 'feedback') : 'on';
  const operationId = field(form, 'operationId');
  const operationTime = new Date(field(form, 'operationTime'));
  const events: EventInput[] = [];
  if (!UUID.test(mediaId) || !occurredAt || note.length > 2000 ||
      (rating && !/^(?:[1-9]|10)$/.test(rating)) ||
      (viewing && !['watched', 'rewatched', 'started', 'abandoned'].includes(viewing)) ||
      (alreadyWatched && alreadyWatched !== 'on') ||
      (feedback && feedback !== 'on') ||
      (note && viewing !== 'watched' && viewing !== 'rewatched')) {
    return { message: 'Check the title, viewing date, rating and note.', error: true };
  }
  const source = feedback === 'on' ? 'recommendation-feedback' : 'cinema';
  const event = (kind: EventInput['kind'], context = {}, at = new Date()) => ({
    mediaId, occurredAt: !refresh && Number.isFinite(operationTime.getTime()) ? operationTime : at,
    idempotencyKey: !refresh ? operationId : randomUUID(), source, kind, context,
  });
  if (alreadyWatched === 'on') {
    events.push(event('watch_date_unknown', { viewingDateKnown: false, confirmedFrom: 'recommendation-card' }));
  }
  if (viewing === 'watched' || viewing === 'rewatched') {
    events.push(event(viewing === 'watched' ? 'watch_completed' : 'rewatch_completed',
      { ...(note && { note }), ...(rating && { rating: Number(rating) }) }, occurredAt));
  } else if (viewing) {
    events.push(event(viewing === 'started' ? 'watch_started' : 'watch_abandoned', {}, occurredAt));
  }
  for (const [name, [on, off]] of Object.entries(signalEvents)) {
    const value = field(form, name);
    if (value === 'on' || value === 'off') {
      const context = name === 'snooze' && value === 'on'
        ? { until: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() } : {};
      events.push(event(value === 'on' ? on : off, context));
    }
  }
  if (rating) events.push(event('rating_submitted', { rating: Number(rating) }));
  else if (field(form, 'clearRating') === 'on') events.push(event('rating_removed'));
  if (!events.length) return { message: 'Choose a change to save.', error: true };
  if (!refresh && (events.length !== 1 || viewing || note)) return { message: 'Choose one quick action.', error: true };
  try {
    const saved = await appendInteractions(db, profile, events);
    requestRecommendationRefresh(profile);
    if (refresh) revalidatePath('/', 'layout');
    return {
      message: alreadyWatched === 'on' ? 'Marked as previously watched; no viewing date or rating was added.' : 'Saved to your cinema archive.',
      ...(feedback === 'on' && saved[0] ? { undoEventId: saved[0].id } : {}),
    };
  } catch {
    return { message: 'Could not save your changes. Try again.', error: true };
  }
}

export async function undoRecommendationFeedback(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const eventId = field(form, 'eventId');
  if (!profile || !db || !UUID.test(eventId)) return { message: 'That action is no longer available.', error: true };
  try {
    const [existing] = await db.select().from(interactionEvents).where(and(
      eq(interactionEvents.id, eventId),
      eq(interactionEvents.profileId, profile),
      eq(interactionEvents.source, 'recommendation-feedback'),
      effectiveEvent,
    ));
    if (!existing) return { message: 'That action was already undone or is unavailable.', error: true };
    await appendInteractions(db, profile, [{
      mediaId: existing.mediaId,
      kind: 'interaction_reverted',
      occurredAt: new Date(),
      idempotencyKey: randomUUID(),
      source: 'recommendation-feedback-undo',
      context: { undoOf: existing.id },
      revertsEventId: existing.id,
    }]);
    requestRecommendationRefresh(profile);
    return { message: 'Undone.' };
  } catch {
    return { message: 'Could not undo that action. Refresh and try again.', error: true };
  }
}

export async function undoCardFeedback(eventId: string) {
  const form = new FormData();
  form.set('eventId', eventId);
  return undoRecommendationFeedback({ message: '' }, form);
}

export async function saveTastePreferences(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  if (!profile || !db) return { message: 'Sign in to save your taste preferences.', error: true };
  let submitted: unknown;
  try {
    submitted = JSON.parse(field(form, 'preferences'));
  } catch {
    return { message: 'Review your selected interests and try again.', error: true };
  }
  if (!Array.isArray(submitted) || submitted.length > 200) {
    return { message: 'Choose at most 200 preferences.', error: true };
  }
  const normalized = new Map<string, TastePreferenceInput>();
  for (const item of submitted) {
    if (!item || typeof item !== 'object') return { message: 'A preference entry is invalid.', error: true };
    const preference = item as Record<string, unknown>;
    const dimension = typeof preference.dimension === 'string' ? preference.dimension : '';
    const value = typeof preference.value === 'string' ? preference.value.trim() : '';
    const state = typeof preference.state === 'string' ? preference.state : '';
    const horizon = typeof preference.horizon === 'string' ? preference.horizon : 'long_term';
    if (!preferenceDimensions.has(dimension) || !preferenceStates.has(state) || !preferenceHorizons.has(horizon) ||
        !value || value.length > 120 || /[\u0000-\u001f]/.test(value)) {
      return { message: 'A preference entry is invalid.', error: true };
    }
    const key = `${dimension}:${value.toLocaleLowerCase('en-US')}`;
    const expiresAt = horizon === 'aspirational' ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      : horizon === 'temporary' ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) : null;
    normalized.set(key, {
      profileId: profile,
      dimension: dimension as TastePreferenceInput['dimension'],
      value,
      state: state as TastePreferenceInput['state'],
      horizon: horizon as TastePreferenceInput['horizon'],
      expiresAt,
      updatedAt: new Date(),
    });
  }
  try {
    await db.transaction(async tx => {
      const [ownedProfile] = await tx.select({ id: profiles.id }).from(profiles)
        .where(eq(profiles.id, profile)).for('update');
      if (!ownedProfile) throw new Error('Profile unavailable');
      await tx.update(profiles).set({ tastePreferencesReviewedAt: new Date() })
        .where(eq(profiles.id, profile));
      await tx.delete(tastePreferences).where(eq(tastePreferences.profileId, profile));
      if (normalized.size) await tx.insert(tastePreferences).values([...normalized.values()]);
    });
    requestRecommendationRefresh(profile);
    revalidatePath('/', 'layout');
    return { message: 'Your selected interests now shape recommendations. Learned evidence was kept separate.' };
  } catch {
    return { message: 'Could not save your preferences. Refresh and try again.', error: true };
  }
}

export async function saveFeatureFeedback(
  mediaId: string,
  mode: 'more' | 'less',
  submitted: unknown,
): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  if (!profile || !db) return { message: 'Sign in to steer your taste profile.', error: true };
  if (!UUID.test(mediaId) || !['more', 'less'].includes(mode) ||
      !Array.isArray(submitted) || submitted.length < 1 || submitted.length > 24) {
    return { message: 'Choose one or more title traits to save.', error: true };
  }
  try {
    const result = await db.transaction(async tx => {
      const [ownedProfile] = await tx.select({ id: profiles.id }).from(profiles)
        .where(eq(profiles.id, profile)).for('update');
      if (!ownedProfile) throw new Error('Profile unavailable');
      const [title] = await tx.select({
        genres: media.genres, themes: media.themes, directors: media.directors, actors: media.actors,
        kind: media.kind, language: media.language, releaseYear: media.releaseYear,
      }).from(media).where(eq(media.id, mediaId)).limit(1);
      if (!title) throw new Error('Title unavailable');
      const valid = new Map(titleFeatureFeedbackOptions(title).map(option => [
        `${option.dimension}:${option.value.toLocaleLowerCase('en-US')}`, option,
      ]));
      const requested = new Map<string, ReturnType<typeof titleFeatureFeedbackOptions>[number]>();
      for (const item of submitted) {
        if (!item || typeof item !== 'object') continue;
        const candidate = item as Record<string, unknown>;
        const dimension = typeof candidate.dimension === 'string' ? candidate.dimension : '';
        const value = typeof candidate.value === 'string' ? candidate.value.trim() : '';
        const key = `${dimension}:${value.toLocaleLowerCase('en-US')}`;
        const option = valid.get(key);
        if (option) requested.set(key, option);
      }
      if (!requested.size) throw new Error('No matching title traits');
      const current = await tx.select({ dimension: tastePreferences.dimension, value: tastePreferences.value,
        state: tastePreferences.state, expiresAt: tastePreferences.expiresAt })
        .from(tastePreferences).where(eq(tastePreferences.profileId, profile));
      const currentByKey = new Map(current.filter(item => !item.expiresAt || item.expiresAt.getTime() > Date.now())
        .map(item => [`${item.dimension}:${item.value.toLocaleLowerCase('en-US')}`, item]));
      const state: TastePreferenceInput['state'] = mode === 'more' ? 'interested' : 'less';
      let saved = 0;
      let excluded = 0;
      for (const [key, option] of requested) {
        if (currentByKey.get(key)?.state === 'excluded') { excluded += 1; continue; }
        await tx.insert(tastePreferences).values({
          profileId: profile, dimension: option.dimension, value: option.value, state,
          horizon: 'long_term', expiresAt: null, updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: [tastePreferences.profileId, tastePreferences.dimension, tastePreferences.value],
          set: { state, horizon: 'long_term', expiresAt: null, updatedAt: new Date() },
        });
        saved += 1;
      }
      await tx.update(profiles).set({ tastePreferencesReviewedAt: new Date() }).where(eq(profiles.id, profile));
      return { saved, excluded };
    });
    requestRecommendationRefresh(profile);
    revalidatePath('/', 'layout');
    return {
      message: result.saved
        ? `Saved ${result.saved} title trait${result.saved === 1 ? '' : 's'} as ${mode === 'more' ? 'interests' : 'less interested'}.${result.excluded ? ' Explicitly excluded traits were left unchanged.' : ''}`
        : 'Those traits are excluded from Cinema DNA. Change them in your taste profile first.',
    };
  } catch {
    return { message: 'Could not save this feedback. Refresh and try again.', error: true };
  }
}

export async function recordRecommendationExposure(
  mediaId: string, impressionKey: string, surface: string, source: string, position: number, reason: string,
): Promise<void> {
  const profile = await activeProfile();
  const db = getDatabase();
  const normalizedSurface = surface.trim().toLocaleLowerCase('en-US').replace(/[^a-z0-9:_-]+/g, '_').slice(0, 80);
  const normalizedSource = source.trim().toLocaleLowerCase('en-US').replace(/[^a-z0-9,:_+-]+/g, '_').slice(0, 80) || 'personalized';
  if (!profile || !db || !UUID.test(mediaId) || !UUID.test(impressionKey) || !normalizedSurface ||
      !Number.isInteger(position) || position < 0 || position > 500) return;
  await db.insert(recommendationExposures).values({
    profileId: profile, mediaId, impressionKey, surface: normalizedSurface, source: normalizedSource, position,
    reason: reason.trim().slice(0, 500), modelRevision: `discovery-v4:${TASTE_PROFILE_VERSION}:${EMBEDDING_REVISION}`,
  }).onConflictDoNothing();
}

export async function recordRecommendationOpened(impressionKey: string): Promise<void> {
  const profile = await activeProfile();
  const db = getDatabase();
  if (!profile || !db || !UUID.test(impressionKey)) return;
  await db.update(recommendationExposures).set({ openedAt: new Date() }).where(and(
    eq(recommendationExposures.profileId, profile), eq(recommendationExposures.impressionKey, impressionKey),
    isNull(recommendationExposures.openedAt),
  ));
}

export async function refreshWeeklyDiscoveries(previousState: Feedback, form: FormData): Promise<Feedback> {
  void previousState;
  void form;
  const profile = await activeProfile();
  if (!profile) return { message: 'Sign in to refresh your weekly discoveries.', error: true };
  try {
    const items = await loadWeeklyDiscoveries(profile, true);
    if (!items.length) return { message: 'No current production recommendations are available to refresh yet.', error: true };
    revalidatePath('/discover');
    return { message: `Refreshed this week’s list with ${items.length} personalized title${items.length === 1 ? '' : 's'}.` };
  } catch {
    return { message: 'Weekly Discoveries could not refresh. Your existing list is still available.', error: true };
  }
}

const profileBlendInviteHash = (code: string) => createHash('sha256').update(code).digest('hex');

export async function createProfileBlendInvite(_: Feedback, _form: FormData): Promise<Feedback> {
  void _;
  void _form;
  const profile = await activeProfile();
  const db = getDatabase();
  if (!profile || !db) return { message: 'Sign in to invite someone to a Cinema Blend.', error: true };
  const [active] = await db.select({ id: profileBlends.id }).from(profileBlends).where(and(
    or(eq(profileBlends.profileAId, profile), eq(profileBlends.profileBId, profile)),
    isNull(profileBlends.revokedAt),
  )).limit(1);
  if (active) return { message: 'Revoke your current blend before inviting someone else.', error: true };
  const shareCode = randomBytes(24).toString('base64url');
  try {
    await db.insert(profileBlendInvites).values({
      inviterProfileId: profile, codeHash: profileBlendInviteHash(shareCode),
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    });
    return { message: 'Share this one-time code with the other local profile. Taste sharing begins only after they accept.', shareCode };
  } catch {
    return { message: 'Could not create an invitation. Try again.', error: true };
  }
}

export async function acceptProfileBlendInvite(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const code = field(form, 'code').trim();
  if (!profile || !db) return { message: 'Sign in to accept a Cinema Blend invitation.', error: true };
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) return { message: 'Enter the 32-character invitation code.', error: true };
  try {
    await db.transaction(async tx => {
      const [invite] = await tx.select().from(profileBlendInvites)
        .where(eq(profileBlendInvites.codeHash, profileBlendInviteHash(code))).for('update');
      if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt.getTime() <= Date.now()) {
        throw new Error('This invitation is invalid, expired, or already used.');
      }
      if (invite.inviterProfileId === profile) throw new Error('Sign in to a different local profile to accept this invitation.');
      const participants = [invite.inviterProfileId, profile].sort();
      const lockedProfiles = await tx.select({ id: profiles.id }).from(profiles)
        .where(inArray(profiles.id, participants)).orderBy(asc(profiles.id)).for('update');
      if (lockedProfiles.length !== 2) throw new Error('One of these local profiles is no longer available.');
      const [existing] = await tx.select({ id: profileBlends.id }).from(profileBlends).where(and(
        or(inArray(profileBlends.profileAId, participants), inArray(profileBlends.profileBId, participants)),
        isNull(profileBlends.revokedAt),
      )).limit(1);
      if (existing) throw new Error('One profile already belongs to an active blend.');
      await tx.update(profileBlendInvites).set({ acceptedByProfileId: profile, acceptedAt: new Date() })
        .where(eq(profileBlendInvites.id, invite.id));
      await tx.insert(profileBlends).values({ profileAId: participants[0], profileBId: participants[1] }).onConflictDoUpdate({
        target: [profileBlends.profileAId, profileBlends.profileBId],
        set: { createdAt: new Date(), revokedAt: null },
      });
    });
    revalidatePath('/discover');
    return { message: 'Cinema Blend is active. Both profiles can now explore shared recommendations and either can revoke access.' };
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Could not accept this invitation.', error: true };
  }
}

export async function revokeProfileBlend(_: Feedback, _form: FormData): Promise<Feedback> {
  void _;
  void _form;
  const profile = await activeProfile();
  const db = getDatabase();
  if (!profile || !db) return { message: 'Sign in to manage your Cinema Blend.', error: true };
  const revokedAt = new Date();
  const result = await db.update(profileBlends).set({ revokedAt }).where(and(
    or(eq(profileBlends.profileAId, profile), eq(profileBlends.profileBId, profile)),
    isNull(profileBlends.revokedAt),
  )).returning({ id: profileBlends.id });
  revalidatePath('/discover');
  return result.length ? { message: 'Cinema Blend access has been revoked for both profiles.' }
    : { message: 'There is no active Cinema Blend to revoke.', error: true };
}

export async function editDiary(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const id = field(form, 'id');
  if (!profile || !db || !UUID.test(id)) return { message: 'Viewing entry unavailable.', error: true };
  const [existing] = await db.select().from(interactionEvents)
    .where(and(eq(interactionEvents.id, id), eq(interactionEvents.profileId, profile), effectiveEvent));
  if (!existing || !viewingKinds.some(kind => kind === existing.kind)) {
    return { message: 'Viewing entry unavailable.', error: true };
  }
  const remove = field(form, 'operation') === 'delete';
  const note = field(form, 'note');
  const rating = field(form, 'rating');
  const date = viewDate(field(form, 'date'));
  if (!remove && (!date || note.length > 2000 || (rating && !/^(?:[1-9]|10)$/.test(rating)))) {
    return { message: 'Check the date, note and rating.', error: true };
  }
  const base = { mediaId: existing.mediaId, source: 'diary' };
  const events: EventInput[] = [{
    ...base, kind: 'interaction_reverted', occurredAt: new Date(), idempotencyKey: randomUUID(), revertsEventId: id,
  }];
  if (!remove && date) events.push({
    ...base, kind: existing.kind, occurredAt: date.toISOString().slice(0, 10) === existing.occurredAt.toISOString().slice(0, 10)
      ? existing.occurredAt : date, idempotencyKey: randomUUID(),
    context: { ...existing.context, note, rating: rating ? Number(rating) : null,
      replacesViewingEventId: existing.context.replacesViewingEventId ?? existing.id },
  });
  try {
    await appendInteractions(db, profile, events);
    requestRecommendationRefresh(profile);
    revalidatePath('/', 'layout');
    return { message: remove ? 'Viewing entry removed.' : 'Diary entry updated.' };
  } catch {
    return { message: 'The diary changed. Refresh and try again.', error: true };
  }
}

export async function changeCollection(_: Feedback, form: FormData): Promise<Feedback> {
  const db = getDatabase();
  const profile = await activeProfile();
  const operation = field(form, 'operation');
  const id = field(form, 'id');
  const mediaId = field(form, 'mediaId');
  const name = field(form, 'name');
  if (!profile || !db || !['create', 'rename', 'add', 'remove', 'up', 'down', 'delete'].includes(operation) ||
      (operation !== 'create' && !UUID.test(id)) ||
      (['create', 'rename'].includes(operation) && (!name || name.length > 100)) ||
      (['add', 'remove', 'up', 'down'].includes(operation) && !UUID.test(mediaId))) {
    return { message: 'Check the collection name or title.', error: true };
  }
  try {
    await db.transaction(async tx => {
      if (operation === 'create') {
        await tx.insert(collections).values({ profileId: profile, name });
        return;
      }
      const owned = and(eq(collections.id, id), eq(collections.profileId, profile));
      const [collection] = await tx.select().from(collections).where(owned).for('update');
      if (!collection) throw new Error('Collection unavailable');
      if (collection.collectionType !== 'manual' && ['add', 'remove', 'up', 'down'].includes(operation)) {
        throw new Error('Generated collection membership is controlled by its saved specification');
      }
      const item = and(eq(collectionItems.collectionId, id), eq(collectionItems.mediaId, mediaId));
      switch (operation) {
        case 'rename': await tx.update(collections).set({ name }).where(owned); break;
        case 'delete': await tx.delete(collections).where(owned); break;
        case 'remove': await tx.delete(collectionItems).where(item); break;
        case 'add': {
          const [title] = await tx.select({ id: media.id }).from(media).where(eq(media.id, mediaId));
          if (!title) throw new Error('Title unavailable');
          const [last] = await tx.select({ position: sql<number>`coalesce(max(${collectionItems.position}), 0)` })
            .from(collectionItems).where(eq(collectionItems.collectionId, id));
          await tx.insert(collectionItems).values({ collectionId: id, mediaId, position: last.position + 1 }).onConflictDoNothing();
          break;
        }
        case 'up':
        case 'down': {
          const items = await tx.select().from(collectionItems).where(eq(collectionItems.collectionId, id))
            .orderBy(collectionItems.position, collectionItems.mediaId);
          const index = items.findIndex(entry => entry.mediaId === mediaId);
          const current = items[index];
          const neighbor = items[index + (operation === 'up' ? -1 : 1)];
          if (current && neighbor) {
            await tx.update(collectionItems).set({ position: neighbor.position }).where(item);
            await tx.update(collectionItems).set({ position: current.position }).where(and(
              eq(collectionItems.collectionId, id), eq(collectionItems.mediaId, neighbor.mediaId)));
          }
          break;
        }
      }
    });
    revalidatePath('/', 'layout');
    return { message: operation === 'delete' ? 'Collection deleted.' : 'Collection saved.' };
  } catch {
    return { message: 'Could not update that collection.', error: true };
  }
}

export async function batchCollectionMembership(input: {
  collectionId: string; mediaIds: string[]; operation: 'add' | 'remove';
}): Promise<{ message: string; error?: boolean; changedIds?: string[] }> {
  const profile = await activeProfile();
  const db = getDatabase();
  if (!profile || !db) return { message: 'Sign in to update collections.', error: true };
  const ids = [...new Set(input.mediaIds)].filter(id => UUID.test(id));
  if (!UUID.test(input.collectionId) || !['add', 'remove'].includes(input.operation) || !ids.length || ids.length > 100) {
    return { message: 'Choose a valid collection action and up to 100 titles.', error: true };
  }
  try {
    const changedIds = await db.transaction(async tx => {
      const [collection] = await tx.select({ id: collections.id, collectionType: collections.collectionType })
        .from(collections).where(and(eq(collections.id, input.collectionId), eq(collections.profileId, profile))).for('update');
      if (!collection || collection.collectionType !== 'manual') throw new Error('Choose one of your saved collections.');
      const existing = await tx.select({ mediaId: collectionItems.mediaId }).from(collectionItems).where(and(
        eq(collectionItems.collectionId, collection.id), inArray(collectionItems.mediaId, ids),
      ));
      const existingIds = new Set(existing.map(item => item.mediaId));
      if (input.operation === 'remove') {
        const removed = ids.filter(id => existingIds.has(id));
        if (removed.length) await tx.delete(collectionItems).where(and(
          eq(collectionItems.collectionId, collection.id), inArray(collectionItems.mediaId, removed),
        ));
        return removed;
      }
      const validRows = await tx.select({ id: media.id }).from(media).where(inArray(media.id, ids));
      const added = validRows.map(item => item.id).filter(id => !existingIds.has(id));
      if (!added.length) return [];
      const [last] = await tx.select({ position: sql<number>`coalesce(max(${collectionItems.position}), 0)` })
        .from(collectionItems).where(eq(collectionItems.collectionId, collection.id));
      await tx.insert(collectionItems).values(added.map((mediaId, index) => ({
        collectionId: collection.id, mediaId, position: last.position + index + 1,
      }))).onConflictDoNothing();
      return added;
    });
    revalidatePath('/', 'layout');
    return { message: input.operation === 'add' ? `${changedIds.length} title${changedIds.length === 1 ? '' : 's'} added to collection.`
      : `${changedIds.length} title${changedIds.length === 1 ? '' : 's'} removed from collection.`, changedIds };
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Could not update that collection.', error: true };
  }
}

export async function createSmartWatchlist(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const name = field(form, 'name');
  const prompt = field(form, 'prompt');
  const refreshPolicy = field(form, 'refreshPolicy');
  if (!profile || !db) return { message: 'Sign in to save a Smart Watchlist.', error: true };
  if (!name || name.length > 100 || prompt.length < 5 || prompt.length > 400 ||
      !['manual', 'daily', 'weekly'].includes(refreshPolicy)) {
    return { message: 'Add a name, a supported request, and a refresh schedule.', error: true };
  }
  try {
    const [facets, seedMediaId] = await Promise.all([catalogFacets(), resolveSmartWatchlistSeed(prompt)]);
    const spec = parseSmartWatchlistPrompt(prompt, facets, seedMediaId);
    if (!spec) return { message: 'Add a local format, catalog genre/theme, runtime, year, or a quoted related title.', error: true };
    const [created] = await db.insert(collections).values({
      profileId: profile, name, collectionType: 'smart', smartPrompt: prompt, smartSpec: spec,
      refreshPolicy: refreshPolicy as 'manual' | 'daily' | 'weekly', frozen: false,
    }).returning({ id: collections.id });
    const count = await refreshSmartWatchlist(profile, created.id, true).catch(() => 0);
    revalidatePath('/', 'layout');
    return { message: count ? `Smart Watchlist saved with ${count} recommendations.` : 'Smart Watchlist saved. No current recommendations match yet.' };
  } catch {
    return { message: 'Could not save this Smart Watchlist.', error: true };
  }
}

export async function updateSmartWatchlist(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const id = field(form, 'id');
  const name = field(form, 'name');
  const prompt = field(form, 'prompt');
  const refreshPolicy = field(form, 'refreshPolicy');
  if (!profile || !db || !UUID.test(id) || !name || name.length > 100 || prompt.length < 5 || prompt.length > 400 ||
      !['manual', 'daily', 'weekly'].includes(refreshPolicy)) {
    return { message: 'Check the Smart Watchlist name, request, and schedule.', error: true };
  }
  try {
    const [facets, seedMediaId] = await Promise.all([catalogFacets(), resolveSmartWatchlistSeed(prompt)]);
    const spec = parseSmartWatchlistPrompt(prompt, facets, seedMediaId);
    if (!spec) return { message: 'Add a local format, catalog genre/theme, runtime, year, or a quoted related title.', error: true };
    const [updated] = await db.update(collections).set({
      name, smartPrompt: prompt, smartSpec: spec, refreshPolicy: refreshPolicy as 'manual' | 'daily' | 'weekly',
      lastRefreshedAt: null,
    }).where(and(eq(collections.id, id), eq(collections.profileId, profile), eq(collections.collectionType, 'smart')))
      .returning({ id: collections.id });
    if (!updated) return { message: 'That Smart Watchlist is unavailable.', error: true };
    const count = await refreshSmartWatchlist(profile, id, true).catch(() => 0);
    revalidatePath('/', 'layout');
    return { message: count ? `Specification saved; ${count} recommendations match.` : 'Specification saved. No current recommendations match yet.' };
  } catch {
    return { message: 'Could not update this Smart Watchlist.', error: true };
  }
}

export async function refreshSmartWatchlistNow(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const id = field(form, 'id');
  if (!profile || !getDatabase() || !UUID.test(id)) return { message: 'Smart Watchlist unavailable.', error: true };
  try {
    const count = await refreshSmartWatchlist(profile, id, true);
    revalidatePath('/', 'layout');
    return { message: `${count} recommendations match this specification.` };
  } catch {
    return { message: 'Could not refresh this Smart Watchlist.', error: true };
  }
}

export async function setSmartWatchlistFrozen(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const id = field(form, 'id');
  const frozen = field(form, 'frozen');
  if (!profile || !db || !UUID.test(id) || !['true', 'false'].includes(frozen)) {
    return { message: 'Smart Watchlist unavailable.', error: true };
  }
  const [updated] = await db.update(collections).set({ frozen: frozen === 'true' })
    .where(and(eq(collections.id, id), eq(collections.profileId, profile), inArray(collections.collectionType, ['smart', 'mix'])))
    .returning({ id: collections.id });
  if (!updated) return { message: 'Smart Watchlist unavailable.', error: true };
  revalidatePath('/', 'layout');
  return { message: frozen === 'true' ? 'Smart Watchlist frozen.' : 'Automatic refresh resumed.' };
}

export async function setGeneratedCollectionPinned(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const id = field(form, 'id');
  const pinned = field(form, 'pinned');
  if (!profile || !db || !UUID.test(id) || !['true', 'false'].includes(pinned)) {
    return { message: 'Generated collection unavailable.', error: true };
  }
  const [updated] = await db.update(collections).set({ pinned: pinned === 'true' })
    .where(and(eq(collections.id, id), eq(collections.profileId, profile), inArray(collections.collectionType, ['smart', 'mix'])))
    .returning({ id: collections.id });
  if (!updated) return { message: 'Generated collection unavailable.', error: true };
  revalidatePath('/', 'layout');
  return { message: pinned === 'true' ? 'Collection pinned below navigation.' : 'Collection unpinned.' };
}

export async function setGeneratedCollectionArchived(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const id = field(form, 'id');
  const archived = field(form, 'archived');
  if (!profile || !db || !UUID.test(id) || !['true', 'false'].includes(archived)) {
    return { message: 'Generated collection unavailable.', error: true };
  }
  const [updated] = await db.update(collections).set({ archived: archived === 'true' })
    .where(and(eq(collections.id, id), eq(collections.profileId, profile), inArray(collections.collectionType, ['smart', 'mix'])))
    .returning({ id: collections.id });
  if (!updated) return { message: 'Generated collection unavailable.', error: true };
  revalidatePath('/', 'layout');
  return { message: archived === 'true' ? 'Collection archived.' : 'Collection restored.' };
}

export async function setCreatorFollow(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const operation = field(form, 'operation');
  const role = field(form, 'role');
  const name = field(form, 'name');
  const nameKey = creatorNameKey(name);
  if (!profile || !db || !['follow', 'unfollow'].includes(operation) ||
      !['actor', 'director', 'writer', 'studio'].includes(role) || !nameKey || nameKey.length > 120 || /[\u0000-\u001f]/.test(name)) {
    return { message: 'Choose a verified creator or studio.', error: true };
  }
  try {
    if (operation === 'follow') {
      await db.insert(creatorFollows).values({ profileId: profile, role: role as 'actor' | 'director' | 'writer' | 'studio', name: name.trim(), nameKey })
        .onConflictDoNothing();
    } else {
      await db.delete(creatorFollows).where(and(
        eq(creatorFollows.profileId, profile),
        eq(creatorFollows.role, role as 'actor' | 'director' | 'writer' | 'studio'),
        eq(creatorFollows.nameKey, nameKey),
      ));
    }
    revalidatePath('/', 'layout');
    return { message: operation === 'follow' ? `Following ${name.trim()}.` : `Unfollowed ${name.trim()}.` };
  } catch {
    return { message: 'Could not update this follow. Try again.', error: true };
  }
}

export async function hideFromGeneratedCollection(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const collectionId = field(form, 'collectionId');
  const mediaId = field(form, 'mediaId');
  if (!profile || !db || !UUID.test(collectionId) || !UUID.test(mediaId)) {
    return { message: 'Generated collection item unavailable.', error: true };
  }
  const [collection] = await db.select({ id: collections.id }).from(collections).where(and(
    eq(collections.id, collectionId), eq(collections.profileId, profile), inArray(collections.collectionType, ['smart', 'mix']),
  ));
  if (!collection) return { message: 'Generated collection unavailable.', error: true };
  await db.insert(generatedCollectionExclusions).values({ collectionId, mediaId }).onConflictDoNothing();
  await db.delete(collectionItems).where(and(eq(collectionItems.collectionId, collectionId), eq(collectionItems.mediaId, mediaId)));
  revalidatePath(`/library/collections/${collectionId}`);
  revalidatePath('/', 'layout');
  return { message: 'Hidden from this collection only. Other recommendations and your taste were unchanged.' };
}

export async function restoreGeneratedCollectionItem(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const collectionId = field(form, 'collectionId');
  const mediaId = field(form, 'mediaId');
  if (!profile || !db || !UUID.test(collectionId) || !UUID.test(mediaId)) {
    return { message: 'Generated collection item unavailable.', error: true };
  }
  const [collection] = await db.select({ id: collections.id }).from(collections).where(and(
    eq(collections.id, collectionId), eq(collections.profileId, profile), inArray(collections.collectionType, ['smart', 'mix']),
  ));
  if (!collection) return { message: 'Generated collection unavailable.', error: true };
  await db.delete(generatedCollectionExclusions).where(and(
    eq(generatedCollectionExclusions.collectionId, collectionId), eq(generatedCollectionExclusions.mediaId, mediaId),
  ));
  await refreshSmartWatchlist(profile, collectionId, true);
  revalidatePath(`/library/collections/${collectionId}`);
  revalidatePath('/', 'layout');
  return { message: 'This title can appear in the generated collection again.' };
}

export async function saveArtworkSelection(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const mediaId = field(form, 'mediaId');
  const assetType = field(form, 'assetType');
  const provider = field(form, 'provider');
  const sourceUrl = normalizeArtworkSource(field(form, 'sourceUrl'));
  const attribution = field(form, 'attribution').slice(0, 500);
  const expectedHost = ({ tmdb: 'image.tmdb.org', omdb: 'm.media-amazon.com', fanart: 'assets.fanart.tv' } as const)[provider as 'tmdb' | 'omdb' | 'fanart'];
  if (!profile || !db || !UUID.test(mediaId) || !['poster', 'backdrop', 'logo'].includes(assetType)
    || !expectedHost || !sourceUrl || new URL(sourceUrl).hostname !== expectedHost
    || (provider === 'fanart' && !attribution)) {
    return { message: 'Select artwork from an available, credited provider.', error: true };
  }
  try {
    await db.insert(artworkSelections).values({
      profileId: profile,
      mediaId,
      assetType,
      provider,
      sourceUrl,
      attribution: attribution || provider.toUpperCase(),
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: [artworkSelections.profileId, artworkSelections.mediaId, artworkSelections.assetType],
      set: { provider, sourceUrl, attribution: attribution || provider.toUpperCase(), updatedAt: new Date() },
    });
    revalidatePath('/', 'layout');
    revalidatePath('/catalog/' + mediaId);
    return { message: 'Artwork choice saved.' };
  } catch {
    return { message: 'Could not save that artwork choice.', error: true };
  }
}

export async function clearArtworkSelection(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const mediaId = field(form, 'mediaId');
  const assetType = field(form, 'assetType');
  if (!profile || !db || !UUID.test(mediaId) || !['poster', 'backdrop', 'logo'].includes(assetType)) {
    return { message: 'Artwork selection is unavailable.', error: true };
  }
  await db.delete(artworkSelections).where(and(
    eq(artworkSelections.profileId, profile),
    eq(artworkSelections.mediaId, mediaId),
    eq(artworkSelections.assetType, assetType),
  ));
  revalidatePath('/', 'layout');
  revalidatePath('/catalog/' + mediaId);
  return { message: 'Automatic artwork restored.' };
}

export async function queueWatchmodeAvailability(_: Feedback, form: FormData): Promise<Feedback> {
  const profile = await activeProfile();
  const db = getDatabase();
  const mediaId = field(form, 'mediaId');
  if (!profile || !db || !UUID.test(mediaId)) return { message: 'Availability lookup is unavailable.', error: true };
  if (!process.env.WATCHMODE_API_KEY) return { message: 'Watchmode is not configured in provider integrations.', error: true };
  const [identifier] = await db.select({ id: mediaIdentifiers.externalId }).from(mediaIdentifiers)
    .where(and(eq(mediaIdentifiers.mediaId, mediaId), eq(mediaIdentifiers.provider, 'imdb'))).limit(1);
  if (!identifier?.id || !/^tt\d{7,10}$/.test(identifier.id)) {
    return { message: 'This title does not have a verified IMDb mapping for Watchmode.', error: true };
  }
  const [cached] = await db.select({ status: mediaProviderMetadata.status, retryAfter: mediaProviderMetadata.retryAfter })
    .from(mediaProviderMetadata).where(and(eq(mediaProviderMetadata.mediaId, mediaId),
      eq(mediaProviderMetadata.provider, 'watchmode'))).limit(1);
  if (cached?.status === 'complete' && cached.retryAfter && cached.retryAfter.getTime() > Date.now()) {
    return { message: 'Streaming availability is already current.' };
  }
  try {
    await db.insert(mediaProviderMetadata).values({
      mediaId, provider: 'watchmode', status: 'pending', payload: {}, retryAfter: new Date(0), lastError: null,
    }).onConflictDoUpdate({
      target: [mediaProviderMetadata.mediaId, mediaProviderMetadata.provider],
      set: { status: 'pending', retryAfter: new Date(0), lastError: null },
    });
    revalidatePath('/catalog/' + mediaId);
    return { message: 'Availability lookup queued. This page will show the result after the background worker refreshes it.' };
  } catch {
    return { message: 'Could not queue the Watchmode lookup.', error: true };
  }
}
