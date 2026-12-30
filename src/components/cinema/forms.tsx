'use client';

import { useActionState, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { saveInteraction, undoRecommendationFeedback, type Feedback } from '@/lib/cinema/actions';
import type { State } from '@/lib/cinema/catalog';
import { RatingEditor, UndoInteractionMutationButton } from './rating-editor';
import { isValidPersonalRating } from '@/lib/cinema/rating-rules';

type Action = (state: Feedback, form: FormData) => Promise<Feedback>;

export function ActionForm({ action, children, label = 'Save', confirm, inline, primary, beforeSubmit }: {
  action: Action; children: ReactNode; label?: string; confirm?: string; inline?: boolean; primary?: boolean;
  beforeSubmit?: (event: FormEvent<HTMLFormElement>) => boolean;
}) {
  const router = useRouter();
  const [result, submit, pending] = useActionState(action, { message: '' });
  function check(event: FormEvent<HTMLFormElement>) {
    if (confirm && !window.confirm(confirm)) { event.preventDefault(); return; }
    if (beforeSubmit && !beforeSubmit(event)) event.preventDefault();
  }
  return <form className={inline ? 'cinema-row' : 'cinema-form'} action={submit} onSubmit={check}>
    {children}
    <button className={`cinema-button${primary ? ' primary' : ''}`} disabled={pending}>{pending ? 'Saving…' : label}</button>
    {result.undoMutationId && <UndoInteractionMutationButton mutationId={result.undoMutationId}
      onUndone={() => router.refresh()} />}
    {result.message && <span className="cinema-feedback" role={result.error ? 'alert' : 'status'}>{result.message}</span>}
  </form>;
}

export function QuickSignal({ id, name, value = 'on', label, primary }: {
  id: string; name: string; value?: string; label: string; primary?: boolean;
}) {
  return <div className="quick-signal">
    <ActionForm action={saveInteraction} label={label} inline primary={primary}>
      <input type="hidden" name="mediaId" value={id} />
      <input type="hidden" name={name} value={value} />
      <input type="hidden" name="feedback" value="on" />
    </ActionForm>
  </div>;
}

export function RecommendationSignal({
  id, name, label, value = 'on', disabled = false, kind = 'movie', title = 'this title',
  rating = null, ratingUpdatedAt,
}: {
  id: string;
  name: 'alreadyWatched' | 'interested' | 'watchlist';
  label: string;
  value?: string;
  disabled?: boolean;
  kind?: 'movie' | 'series' | 'season' | 'episode';
  title?: string;
  rating?: number | null;
  ratingUpdatedAt?: Date | string | null;
}) {
  const [ratingRequest, setRatingRequest] = useState(0);
  const [result, submit, pending] = useActionState(saveInteraction, { message: '' });
  return <div className="recommendation-signal">
    {name === 'alreadyWatched'
      ? <button className="card-action" type="button" disabled={pending || disabled}
        aria-label={label} title={label} onClick={() => setRatingRequest(request => request + 1)}>
        {pending ? 'Saving…' : label}
      </button>
      : <form action={submit}>
        <input type="hidden" name="mediaId" value={id} />
        <input type="hidden" name={name} value={value} />
        <input type="hidden" name="feedback" value="on" />
        <button className="card-action" type="submit" disabled={pending || disabled}
          aria-label={label} title={label}>{pending ? 'Saving…' : label}</button>
      </form>}
    {name === 'alreadyWatched' && <RatingEditor mediaId={id} title={title} kind={kind}
      rating={rating} ratingUpdatedAt={ratingUpdatedAt}
      openRequest={ratingRequest} requestIntent="watched" triggerLabel="Edit personal rating" />}
    {result.undoEventId && <UndoRecommendation eventId={result.undoEventId} />}
    {result.message && <span className="cinema-feedback" role={result.error ? 'alert' : 'status'}>{result.message}</span>}
  </div>;
}

function UndoRecommendation({ eventId }: { eventId: string }) {
  const [result, submit, pending] = useActionState(undoRecommendationFeedback, { message: '' });
  return <form action={submit} className="undo-recommendation">
    <input type="hidden" name="eventId" value={eventId} />
    <button className="card-action" type="submit" disabled={pending} aria-label="Undo recommendation feedback">
      {pending ? 'Undoing…' : result.message === 'Undone.' ? 'Undone' : 'Undo'}
    </button>
  </form>;
}

const signals = [
  ['liked', 'Liked', 'liked'], ['loved', 'Loved', 'favorite'],
  ['wantsToRewatch', 'Would rewatch', 'wantsToRewatch'], ['wouldRecommend', 'Would recommend', 'wouldRecommend'],
  ['watchlist', 'On watchlist', 'watchlisted'],
] as const;

export function LogForm({ id, state, title, kind = 'movie', rewatch = false }: {
  id: string;
  title?: string;
  state?: State | null;
  kind?: 'movie' | 'series' | 'season' | 'episode';
  rewatch?: boolean;
}) {
  const [ratingRequest, setRatingRequest] = useState(0);
  const [requestIntent, setRequestIntent] = useState<'watched' | 'rewatched' | 'dropped'>('watched');
  const currentRating = isValidPersonalRating(state?.rating) ? state.rating : null;
  const canRate = true;

  function beforeSubmit(event: FormEvent<HTMLFormElement>) {
    const viewing = new FormData(event.currentTarget).get('viewing');
    if ((viewing === 'watched' || viewing === 'rewatched') && currentRating === null) {
      setRequestIntent(viewing === 'rewatched' ? 'rewatched' : 'watched');
      setRatingRequest(request => request + 1);
      return false;
    }
    if (kind === 'series' && viewing === 'abandoned' &&
        (currentRating === null || currentRating > 4)) {
      setRequestIntent('dropped');
      setRatingRequest(request => request + 1);
      return false;
    }
    return true;
  }

  return <div className="cinema-stack">
    {canRate && <RatingEditor mediaId={id} title={title ?? 'Your title'} kind={kind} rating={currentRating}
      ratingUpdatedAt={state?.ratingUpdatedAt} viewingStatus={state?.viewingStatus}
      openRequest={ratingRequest} requestIntent={requestIntent} />}
    <ActionForm action={saveInteraction} label="Save changes" primary beforeSubmit={beforeSubmit}>
      <input type="hidden" name="mediaId" value={id} />
      <div className="cinema-filters">
        <label>{kind === 'series' ? 'Series status' : 'Viewing event'}<select name="viewing"
          defaultValue={rewatch ? 'rewatched' : state?.viewingStatus === 'started' ? 'started'
            : state?.viewingStatus === 'paused' ? 'paused' : ''}>
          <option value="">No viewing change</option>
          {kind === 'series' ? <>
            <option value="started">Watching</option>
            <option value="paused">Maybe later</option>
            <option value="watched">Finished</option>
            <option value="abandoned">Didn’t like it / Dropped</option>
            <option value="rewatched">Log a rewatch</option>
          </> : <>
            <option value="watched">Mark as watched</option>
            <option value="rewatched">Log a rewatch</option>
            <option value="started">Started</option>
            <option value="abandoned">Abandoned</option>
          </>}
        </select></label>
        <label>Viewing date (UTC, optional)<input type="date" name="date" /></label>
      </div>
      <fieldset><legend>Personal signals</legend>{signals.map(([name, label, key]) => <label key={name}>
        {label}<select name={name}>
          <option value="">{state?.[key] ? 'Set · keep as is' : 'Not set · keep as is'}</option>
          <option value="on">Set</option><option value="off">Clear</option>
        </select>
      </label>)}</fieldset>
      <label>Diary note (with a watch or rewatch)<textarea name="note" maxLength={2000} rows={3} /></label>
    </ActionForm>
  </div>;
}
