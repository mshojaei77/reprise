import type { interactionEvents } from './schema';

type Event = Pick<typeof interactionEvents.$inferSelect,
  'id' | 'kind' | 'occurredAt' | 'source' | 'context' | 'revertsEventId'
>;

export function projectInteractions(events: readonly Event[]) {
  const reverted = new Set(events.flatMap((event) => event.revertsEventId ? [event.revertsEventId] : []));
  const positions = new Map(events.map((event, index) => [event.id, index]));
  const effective = events.flatMap((event, index) => {
    if (reverted.has(event.id)) return [];
    const replacement = event.context.replacesViewingEventId;
    const original = typeof replacement === 'string' ? positions.get(replacement) : undefined;
    return [{ event, position: original ?? index }];
  }).sort((a, b) => a.position - b.position);
  const state = {
    favorite: false,
    liked: false,
    rating: null as number | null,
    ratedAt: null as Date | null,
    ratingSource: null as string | null,
    watchlisted: false,
    notInterested: false,
    hidden: false,
    tasteExcluded: false,
    snoozedUntil: null as Date | null,
    wantsToRewatch: false,
    wouldRecommend: false,
    viewingStatus: null as 'started' | 'finished' | 'abandoned' | null,
    watchCount: 0,
    rewatchCount: 0,
    unknownDateWatchCount: 0,
    lastWatchedAt: null as Date | null,
  };

  for (const { event } of effective) {
    switch (event.kind) {
      case 'favorite_added': state.favorite = true; break;
      case 'favorite_removed': state.favorite = false; break;
      case 'liked': state.liked = true; break;
      case 'like_removed': state.liked = false; break;
      case 'rating_submitted':
      case 'rating_updated':
        state.rating = Number(event.context.rating);
        state.ratedAt = event.occurredAt;
        state.ratingSource = event.source;
        break;
      case 'rating_removed':
        state.rating = null;
        state.ratedAt = null;
        state.ratingSource = null;
        break;
      case 'watchlist_added': state.watchlisted = true; break;
      case 'watchlist_removed': state.watchlisted = false; break;
      case 'not_interested': state.notInterested = true; break;
      case 'interest_restored': state.notInterested = false; break;
      case 'item_hidden': state.hidden = true; break;
      case 'item_unhidden': state.hidden = false; break;
      case 'taste_signal_excluded': state.tasteExcluded = true; break;
      case 'taste_signal_included': state.tasteExcluded = false; break;
      case 'recommendation_snoozed': {
        const until = event.context.until;
        const time = typeof until === 'string' ? Date.parse(until) : Number.NaN;
        state.snoozedUntil = Number.isFinite(time) ? new Date(time) : null;
        break;
      }
      case 'recommendation_snooze_cleared': state.snoozedUntil = null; break;
      case 'rewatch_intent_submitted': state.wantsToRewatch = true; break;
      case 'rewatch_intent_removed': state.wantsToRewatch = false; break;
      case 'would_recommend': state.wouldRecommend = true; break;
      case 'recommendation_intent_removed': state.wouldRecommend = false; break;
      case 'watch_started':
      case 'rewatch_started': state.viewingStatus = 'started'; break;
      case 'watch_abandoned': state.viewingStatus = 'abandoned'; break;
      case 'watch_completed':
      case 'rewatch_completed':
        state.viewingStatus = 'finished';
        state.watchCount += 1;
        if (event.kind === 'rewatch_completed') state.rewatchCount += 1;
        if (!state.lastWatchedAt || event.occurredAt > state.lastWatchedAt) {
          state.lastWatchedAt = event.occurredAt;
        }
        break;
      case 'watch_date_unknown':
        state.viewingStatus = 'finished';
        state.watchCount += 1;
        state.unknownDateWatchCount += 1;
        break;
    }
  }
  return state;
}
