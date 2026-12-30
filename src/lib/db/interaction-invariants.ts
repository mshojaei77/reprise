import { isValidPersonalRating } from '../cinema/rating-rules';

type MediaKind = 'movie' | 'series' | 'season' | 'episode';
type ViewingStatus = 'started' | 'paused' | 'finished' | 'abandoned' | null;
type RatingState = { rating: number | null; viewingStatus: ViewingStatus };
type InteractionKind =
  | 'watch_completed' | 'rewatch_completed' | 'watch_date_unknown' | 'watch_abandoned'
  | 'watch_paused' | 'episode_completed' | 'watch_status_removed' | 'rating_removed' | (string & {});

export class InteractionInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InteractionInvariantError';
  }
}

export function assertValidInteractionMutation(
  mediaKind: MediaKind,
  previous: RatingState,
  projected: RatingState,
  eventKinds: readonly InteractionKind[],
): void {
  const kinds = new Set(eventKinds);
  if (kinds.has('watch_paused') && mediaKind !== 'series') {
    throw new InteractionInvariantError('Only a TV series can be paused.');
  }
  if (kinds.has('episode_completed')) {
    throw new InteractionInvariantError('Episode-by-episode progress is not supported. Track the movie or series as a whole.');
  }
  if ((mediaKind === 'season' || mediaKind === 'episode') &&
      [...kinds].some(kind => ['watch_completed', 'watch_date_unknown', 'rewatch_completed', 'watch_started', 'watch_paused', 'watch_abandoned'].includes(kind))) {
    throw new InteractionInvariantError('Track the movie or TV series as a whole, not a season or episode.');
  }
  if (projected.viewingStatus === 'finished' && !isValidPersonalRating(projected.rating)) {
    throw new InteractionInvariantError('Watched and Finished titles require a personal rating from 1 to 10.');
  }
  if (mediaKind === 'series' &&
      (kinds.has('watch_abandoned') || projected.viewingStatus === 'abandoned') &&
      (!isValidPersonalRating(projected.rating) || projected.rating > 4)) {
    throw new InteractionInvariantError('A dropped series requires an overall personal rating from 1 to 4.');
  }

  const ratingRemoved = kinds.has('rating_removed');
  const wasDropped = mediaKind === 'series' && previous.viewingStatus === 'abandoned';
  if (ratingRemoved && wasDropped && !kinds.has('watch_status_removed')) {
    throw new InteractionInvariantError(
      'A dropped series requires a low rating. Explicitly remove the dropped classification with its rating.',
    );
  }
}
