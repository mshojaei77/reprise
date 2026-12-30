'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FiStar, FiX } from 'react-icons/fi';
import {
  confirmSeriesDropped,
  confirmTitleWatched,
  removePersonalRating,
  savePersonalRating,
  undoInteractionMutation,
  type Feedback,
} from '@/lib/cinema/actions';
import { isValidPersonalRating, parsePersonalRating } from '@/lib/cinema/rating-rules';

type RatingKind = 'movie' | 'series' | 'season' | 'episode';
type RatingIntent = 'edit' | 'watched' | 'rewatched' | 'dropped';

type RatingEditorProps = {
  mediaId: string;
  title: string;
  kind: RatingKind;
  rating: number | null;
  ratingUpdatedAt?: Date | string | null;
  viewingStatus?: 'started' | 'paused' | 'finished' | 'abandoned' | null;
  openRequest?: number;
  requestIntent?: Exclude<RatingIntent, 'edit'>;
  triggerLabel?: string;
  onConfirmed?: (result: Feedback) => void;
};

export function RatingEditor(props: RatingEditorProps) {
  const updatedAt = props.ratingUpdatedAt instanceof Date
    ? props.ratingUpdatedAt.toISOString()
    : props.ratingUpdatedAt ?? '';
  return <RatingEditorInstance
    key={`${props.mediaId}:${props.rating ?? 'unrated'}:${updatedAt}:${props.viewingStatus ?? ''}`}
    {...props}
  />;
}

function RatingEditorInstance({
  mediaId,
  title,
  kind,
  rating,
  ratingUpdatedAt = null,
  viewingStatus = null,
  openRequest = 0,
  requestIntent = 'watched',
  triggerLabel,
  onConfirmed,
}: RatingEditorProps) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const seenRequest = useRef(openRequest);
  const [intent, setIntent] = useState<RatingIntent>('edit');
  const [currentRating, setCurrentRating] = useState<number | null>(rating);
  const [updatedAt, setUpdatedAt] = useState<string | null>(
    ratingUpdatedAt instanceof Date ? ratingUpdatedAt.toISOString() : ratingUpdatedAt,
  );
  const [selected, setSelected] = useState(rating === null ? '' : String(rating));
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [undoMutationId, setUndoMutationId] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const open = useCallback((nextIntent: RatingIntent) => {
    setIntent(nextIntent);
    setSelected(nextIntent === 'watched' || nextIntent === 'rewatched'
      ? (isValidPersonalRating(currentRating) ? String(currentRating) : '')
      : currentRating === null ? '' : String(currentRating));
    setNotice('');
    setError(false);
    dialog.current?.showModal();
  }, [currentRating]);

  useEffect(() => {
    if (openRequest <= seenRequest.current) return;
    seenRequest.current = openRequest;
    open(requestIntent);
  }, [open, openRequest, requestIntent]);

  const parsed = selected === '' ? null : parsePersonalRating(selected);
  const lowScoreRequired = intent === 'dropped';
  const ratingIsReady = parsed !== null && (!lowScoreRequired || parsed <= 4);
  const question = kind === 'series' ? 'How was the series?'
    : kind === 'season' ? 'How was the season?'
      : kind === 'episode' ? 'How was the episode?' : 'How was the movie?';

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (intent === 'edit' && parsed === null) {
      setError(true);
      setNotice('Choose a valid rating from 1 to 10.');
      return;
    }
    if ((intent === 'watched' || intent === 'rewatched') && parsed === null && currentRating === null) {
      setError(true);
      setNotice('Choose a rating before marking this title watched.');
      return;
    }
    if (lowScoreRequired && !ratingIsReady) {
      setError(true);
      setNotice('A dropped series needs an overall rating from 1 to 4.');
      return;
    }

    const previousRating = currentRating;
    const previousUpdatedAt = updatedAt;
    if (intent === 'edit' && parsed !== null) setCurrentRating(parsed);
    setPending(true);
    setNotice('Saving…');
    setError(false);
    try {
      let result: Feedback;
      if (intent === 'edit') {
        result = await savePersonalRating(mediaId, parsed, previousRating, previousUpdatedAt);
      } else if (intent === 'dropped') {
        result = await confirmSeriesDropped(mediaId, parsed, previousRating, previousUpdatedAt);
      } else {
        result = await confirmTitleWatched(
          mediaId, parsed, previousRating, previousUpdatedAt,
          intent === 'rewatched' ? 'rewatched' : 'watched',
        );
      }
      if (result.error) throw new Error(result.message);
      if (result.savedRating !== undefined) setCurrentRating(result.savedRating);
      if (result.ratingUpdatedAt !== undefined) setUpdatedAt(result.ratingUpdatedAt);
      setNotice(result.message);
      setUndoMutationId(result.undoMutationId ?? null);
      if (intent !== 'edit') onConfirmed?.(result);
      dialog.current?.close();
      router.refresh();
    } catch (caught) {
      setCurrentRating(previousRating);
      setUpdatedAt(previousUpdatedAt);
      setError(true);
      setNotice(caught instanceof Error ? caught.message : 'Could not save your rating. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (currentRating === null || pending) return;
    const removesClassification = kind === 'series' && viewingStatus === 'abandoned';
    if (removesClassification && !window.confirm(
      'This series is marked dropped. Remove its current rating and dropped classification? Historical viewing records will remain.',
    )) return;
    const previousRating = currentRating;
    const previousUpdatedAt = updatedAt;
    setCurrentRating(null);
    setPending(true);
    setNotice('Removing rating…');
    setError(false);
    try {
      const result = await removePersonalRating(
        mediaId, previousRating, previousUpdatedAt, removesClassification,
      );
      if (result.error) throw new Error(result.message);
      setUpdatedAt(null);
      setNotice(result.message);
      setUndoMutationId(null);
      dialog.current?.close();
      router.refresh();
    } catch (caught) {
      setCurrentRating(previousRating);
      setUpdatedAt(previousUpdatedAt);
      setError(true);
      setNotice(caught instanceof Error ? caught.message : 'Could not remove this rating.');
    } finally {
      setPending(false);
    }
  }

  async function finishWithoutRating() {
    if (pending || currentRating !== null || (intent !== 'watched' && intent !== 'rewatched')) return;
    setPending(true);
    setNotice('Saving viewing…');
    setError(false);
    try {
      const result = await confirmTitleWatched(mediaId, null, currentRating, updatedAt,
        intent === 'rewatched' ? 'rewatched' : 'watched');
      if (result.error) throw new Error(result.message);
      setUndoMutationId(result.undoMutationId ?? null);
      setNotice(result.message);
      onConfirmed?.(result);
      dialog.current?.close();
      router.refresh();
    } catch (caught) {
      setError(true);
      setNotice(caught instanceof Error ? caught.message : 'Could not save this viewing.');
    } finally {
      setPending(false);
    }
  }

  async function undo() {
    if (!undoMutationId || pending) return;
    setPending(true);
    setNotice('Undoing…');
    try {
      const form = new FormData();
      form.set('mutationId', undoMutationId);
      const result = await undoInteractionMutation({ message: '' }, form);
      if (result.error) throw new Error(result.message);
      setUndoMutationId(null);
      setNotice(result.message);
      router.refresh();
    } catch (caught) {
      setError(true);
      setNotice(caught instanceof Error ? caught.message : 'Could not undo this confirmation.');
    } finally {
      setPending(false);
    }
  }

  const label = triggerLabel ?? (currentRating === null ? 'Rate title' : `Edit rating, ${currentRating}/10`);
  const heading = intent === 'edit' ? 'Your rating' : question;
  const saveLabel = intent === 'watched'
    ? kind === 'series' ? 'Save rating & mark finished' : 'Save rating & mark watched'
    : intent === 'rewatched'
      ? kind === 'series' ? 'Save rating & log rewatch' : 'Save rating & log rewatch'
      : intent === 'dropped' ? 'Save rating & mark dropped' : 'Save rating';

  return <span className="rating-editor">
    <button type="button" className="cinema-icon-button rating-editor-trigger" disabled={pending}
      aria-label={label} title={label} data-tooltip={label} onClick={() => open('edit')}>
      <FiStar aria-hidden="true" />
    </button>
    <dialog ref={dialog} className="cinema-card-dialog rating-editor-dialog" aria-label={heading}>
      <div className="section-head">
        <div><h2>{heading}</h2><p>{title}</p></div>
        <form method="dialog"><button className="cinema-icon-button" aria-label="Close rating editor" title="Close">
          <FiX aria-hidden="true" />
        </button></form>
      </div>
      <form className="cinema-form" onSubmit={save}>
        <label>
          Overall personal rating (1–10)
          <input type="number" min={1} max={10} step="0.1" inputMode="decimal" value={selected}
            autoFocus onChange={event => setSelected(event.target.value)} />
        </label>
        {lowScoreRequired && <p className="cinema-meta">A dropped series must be rated from 1 to 4.</p>}
        {intent === 'watched' && currentRating === null && <p className="cinema-meta">
          Add a rating now, or defer it and mark the viewing complete.
        </p>}
        <div className="cinema-row">
          <button type="submit" className="cinema-button primary" disabled={pending || !ratingIsReady}>
            {pending ? 'Saving…' : saveLabel}
          </button>
          {intent === 'edit' && currentRating !== null &&
            <button type="button" className="cinema-button" disabled={pending} onClick={remove}>Remove rating</button>}
          {(intent === 'watched' || intent === 'rewatched') && currentRating === null &&
            <button type="button" className="cinema-button" disabled={pending} onClick={finishWithoutRating}>
              {pending ? 'Saving…' : intent === 'rewatched' ? 'Log rewatch without rating'
                : kind === 'series' ? 'Finish without rating' : 'Mark watched without rating'}
            </button>}
          <button type="button" className="cinema-button" disabled={pending} onClick={() => dialog.current?.close()}>
            Cancel
          </button>
        </div>
        {notice && <p className="cinema-feedback" role={error ? 'alert' : 'status'}>{notice}</p>}
      </form>
    </dialog>
    {notice && <span className="cinema-feedback" role={error ? 'alert' : 'status'}>{notice}</span>}
       {undoMutationId && <button type="button" className="cinema-text-link" disabled={pending} onClick={undo}>
       Undo rating/viewing change
    </button>}
    {intent === 'edit' && currentRating !== null && <span className="sr-only">Current rating {currentRating} out of 10.</span>}
  </span>;
}

export function UndoInteractionMutationButton({
  mutationId,
  onUndone,
}: {
  mutationId: string;
  onUndone: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  async function undo() {
    if (pending) return;
    setPending(true);
    setMessage('Undoing…');
    try {
      const form = new FormData();
      form.set('mutationId', mutationId);
      const result = await undoInteractionMutation({ message: '' }, form);
      if (result.error) throw new Error(result.message);
      setMessage(result.message);
      onUndone();
    } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : 'Could not undo this confirmation.');
    } finally {
      setPending(false);
    }
  }
  return <span className="rating-confirmation-undo">
    <button type="button" className="cinema-text-link" disabled={pending} onClick={undo}>
      {pending ? 'Undoing…' : 'Undo action'}
    </button>
    {message && <span className="cinema-feedback" role={error ? 'alert' : 'status'}>{message}</span>}
  </span>;
}
