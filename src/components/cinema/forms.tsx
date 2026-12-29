'use client';

import { useActionState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { saveInteraction, undoRecommendationFeedback, type Feedback } from '@/lib/cinema/actions';
import type { State } from '@/lib/cinema/catalog';

type Action = (state: Feedback, form: FormData) => Promise<Feedback>;

export function ActionForm({ action, children, label = 'Save', confirm, inline, primary }: {
  action: Action; children: ReactNode; label?: string; confirm?: string; inline?: boolean; primary?: boolean;
}) {
  const [result, submit, pending] = useActionState(action, { message: '' });
  function check(event: FormEvent<HTMLFormElement>) {
    if (confirm && !window.confirm(confirm)) event.preventDefault();
  }
  return <form className={inline ? 'cinema-row' : 'cinema-form'} action={submit} onSubmit={check}>
    {children}
    <button className={`cinema-button${primary ? ' primary' : ''}`} disabled={pending}>{pending ? 'Saving…' : label}</button>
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

export function RecommendationSignal({ id, name, label, value = 'on', disabled = false }: {
  id: string;
  name: 'alreadyWatched' | 'interested' | 'watchlist';
  label: string;
  value?: string;
  disabled?: boolean;
}) {
  const [result, submit, pending] = useActionState(saveInteraction, { message: '' });
  return <div className="recommendation-signal">
    <form action={submit}>
      <input type="hidden" name="mediaId" value={id} />
      <input type="hidden" name={name} value={value} />
      <input type="hidden" name="feedback" value="on" />
      <button className="card-action" type="submit" disabled={pending || disabled}
        aria-label={label} title={label}>{pending ? 'Saving…' : label}</button>
    </form>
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

export function LogForm({ id, state, rewatch = false }: { id: string; state?: State | null; rewatch?: boolean }) {
  return <ActionForm action={saveInteraction} label="Save changes" primary>
    <input type="hidden" name="mediaId" value={id} />
    <div className="cinema-filters">
      <label>Viewing event<select name="viewing" defaultValue={rewatch ? 'rewatched' : ''}>
        <option value="">No viewing event</option><option value="watched">Mark as watched</option>
        <option value="rewatched">Log a rewatch</option><option value="started">Started</option><option value="abandoned">Abandoned</option>
      </select></label>
      <label>Viewing date (UTC, optional)<input type="date" name="date" /></label>
      <label>New title rating (1–10)<input name="rating" type="number" min={1} max={10} placeholder={state?.rating?.toString()} /></label>
    </div>
    {state?.rating != null && <label><span><input type="checkbox" name="clearRating" /> Clear existing rating</span></label>}
    <fieldset><legend>Personal signals</legend>{signals.map(([name, label, key]) => <label key={name}>
      {label}<select name={name}>
        <option value="">{state?.[key] ? 'Set · keep as is' : 'Not set · keep as is'}</option>
        <option value="on">Set</option><option value="off">Clear</option>
      </select>
    </label>)}</fieldset>
    <label>Diary note (with a watch or rewatch)<textarea name="note" maxLength={2000} rows={3} /></label>
  </ActionForm>;
}
