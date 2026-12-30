'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { FiBookmark, FiCheckCircle, FiInfo, FiMoreHorizontal, FiRepeat, FiRotateCcw, FiX } from 'react-icons/fi';
import {
  hideFromGeneratedCollection, recordRecommendationExposure, recordRecommendationOpened, restoreGeneratedCollectionItem,
  confirmTitleWatched, saveCardFeedback, saveFeatureFeedback, undoCardFeedback,
} from '@/lib/cinema/actions';
import type { TitleFeatureFeedbackOption } from '@/lib/cinema/feature-feedback';
import { RatingEditor, UndoInteractionMutationButton } from './rating-editor';

export async function sendFeedback(id: string, name: string, value: string) {
  return saveCardFeedback(id, name, value, crypto.randomUUID(), new Date().toISOString());
}

export function undoFeedback(eventId: string) {
  return undoCardFeedback(eventId);
}

export function IconButton({ label, children, onClick, pressed, disabled }: {
  label: string; children: ReactNode; onClick: () => void; pressed?: boolean; disabled?: boolean;
}) {
  return <button type="button" className="cinema-icon-button" aria-label={label} title={label} data-tooltip={label}
    aria-pressed={pressed} disabled={disabled} onClick={onClick}>{children}</button>;
}

export type CardContext = 'discovery' | 'library' | 'watchlist' | 'rewatch';

export function CardActions({ id, title, context, watched, saved, revisit, rating, ratingUpdatedAt, kind = 'movie',
  viewingStatus = null, tasteExcluded = false,
  snoozedUntil, featureOptions = [], exposureSurface, recommendationSource = 'personalized',
  generatedCollectionId, generatedCollectionType, position = 0, reason, children, compact = false }: {
  id: string; title: string; context: CardContext; watched: boolean; saved: boolean;
  revisit: boolean; rating?: number | null; ratingUpdatedAt?: Date | string | null; kind?: 'movie' | 'series' | 'season' | 'episode';
  viewingStatus?: 'started' | 'paused' | 'finished' | 'abandoned' | null; tasteExcluded?: boolean; snoozedUntil?: Date | string | null;
  featureOptions?: TitleFeatureFeedbackOption[]; exposureSurface?: string; recommendationSource?: string; position?: number;
  generatedCollectionId?: string; generatedCollectionType?: 'smart' | 'mix';
  reason?: string; children?: ReactNode; compact?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const impressionKey = useRef<string | null>(null);
  const impressionTask = useRef<Promise<void> | null>(null);
  const lock = useRef(false);
  const [bookmarked, setBookmarked] = useState(saved);
  const [viewed, setViewed] = useState(watched);
  const [queued, setQueued] = useState(revisit);
  const [excludedFromTaste, setExcludedFromTaste] = useState(tasteExcluded);
  const [snoozed, setSnoozed] = useState(Boolean(snoozedUntil));
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>([]);
  const [hidden, setHidden] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [hiddenFromCollection, setHiddenFromCollection] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [undo, setUndo] = useState<{ id: string; restore: () => void }>();
  const [watchedRatingRequest, setWatchedRatingRequest] = useState(0);
  const [watchedUndoMutationId, setWatchedUndoMutationId] = useState<string | null>(null);

  useEffect(() => {
    if ((context !== 'discovery' && context !== 'rewatch') || !exposureSurface || !root.current || impressionKey.current) return;
    const node = root.current;
    const record = () => {
      if (impressionKey.current) return;
      const key = crypto.randomUUID();
      impressionKey.current = key;
      impressionTask.current = recordRecommendationExposure(id, key, exposureSurface, recommendationSource, position, reason ?? '').catch(() => {});
    };
    if (typeof IntersectionObserver === 'undefined') { record(); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.5)) {
        observer.disconnect();
        record();
      }
    }, { threshold: 0.5 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [context, exposureSurface, id, position, reason, recommendationSource]);

  function recordOpen(event: MouseEvent<HTMLDivElement>) {
    if (context !== 'discovery' && context !== 'rewatch') return;
    const target = event.target;
    if (!(target instanceof Element) || !target.closest('a[href^="/catalog/"]')) return;
    if (!impressionKey.current) {
      impressionKey.current = crypto.randomUUID();
      impressionTask.current = recordRecommendationExposure(id, impressionKey.current, exposureSurface ?? 'discovery', recommendationSource, position, reason ?? '').catch(() => {});
    }
    const key = impressionKey.current;
    void (impressionTask.current ?? Promise.resolve()).then(() => recordRecommendationOpened(key)).catch(() => {});
  }

  async function act(name: string, value: string, hide = false) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setNotice('');
    const restore = () => {
      setBookmarked(bookmarked); setViewed(viewed); setQueued(queued); setHidden(hidden);
      setExcludedFromTaste(excludedFromTaste); setSnoozed(snoozed);
    };
    if (name === 'watchlist') setBookmarked(value === 'on');
    if (name === 'alreadyWatched') setViewed(true);
    if (name === 'wantsToRewatch') setQueued(value === 'on');
    if (name === 'tasteExcluded') setExcludedFromTaste(value === 'on');
    if (name === 'snooze') setSnoozed(value === 'on');
    if (hide) setHidden(true);
    try {
      const result = await sendFeedback(id, name, value);
      if (result.error || (!result.undoEventId && !result.undoMutationId)) throw new Error(result.message);
      if (result.undoMutationId) setWatchedUndoMutationId(result.undoMutationId);
      else if (result.undoEventId) setUndo({ id: result.undoEventId, restore });
    } catch {
      restore();
      setNotice('Couldn’t save. Try again.');
    } finally { lock.current = false; setPending(false); }
  }

  async function markWatched() {
    if (lock.current || viewed) return;
    if (rating == null) {
      setWatchedRatingRequest(request => request + 1);
      return;
    }
    lock.current = true;
    setPending(true);
    setNotice('');
    setViewed(true);
    try {
      const result = await confirmTitleWatched(id, null, rating, ratingUpdatedAt instanceof Date
        ? ratingUpdatedAt.toISOString() : ratingUpdatedAt ?? null);
      if (result.error || !result.undoMutationId) throw new Error(result.message);
      setWatchedUndoMutationId(result.undoMutationId);
      setNotice(result.message);
    } catch (error) {
      setViewed(false);
      setNotice(error instanceof Error ? error.message : 'Could not mark this title watched.');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  async function revert() {
    if (!undo || lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      const result = await undoFeedback(undo.id);
      if (result.error) throw new Error();
      undo.restore();
      setUndo(undefined);
      setNotice('');
    } catch { setNotice('Couldn’t undo. Try again.'); }
    finally { lock.current = false; setPending(false); }
  }

  async function steerTaste(mode: 'more' | 'less', options: TitleFeatureFeedbackOption[]) {
    if (lock.current || !options.length) return;
    lock.current = true;
    setPending(true);
    setNotice('');
    try {
      const result = await saveFeatureFeedback(id, mode, options);
      if (result.error) throw new Error(result.message);
      setSelectedFeatures([]);
      setNotice(result.message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Couldn’t save. Try again.');
    } finally { lock.current = false; setPending(false); }
  }

  async function hideFromCollection() {
    if (!generatedCollectionId || lock.current) return;
    lock.current = true;
    setPending(true);
    setNotice('');
    try {
      const form = new FormData();
      form.set('collectionId', generatedCollectionId);
      form.set('mediaId', id);
      const result = await hideFromGeneratedCollection({ message: '' }, form);
      if (result.error) throw new Error(result.message);
      setHiddenFromCollection(true);
      setHidden(true);
      dialog.current?.close();
      setNotice(result.message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not hide this item.');
    } finally { lock.current = false; setPending(false); }
  }

  async function restoreToCollection() {
    if (!generatedCollectionId || lock.current) return;
    lock.current = true;
    setPending(true);
    setNotice('');
    try {
      const form = new FormData();
      form.set('collectionId', generatedCollectionId);
      form.set('mediaId', id);
      const result = await restoreGeneratedCollectionItem({ message: '' }, form);
      if (result.error) throw new Error(result.message);
      setHiddenFromCollection(false);
      setHidden(false);
      setNotice(result.message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not restore this item.');
    } finally { lock.current = false; setPending(false); }
  }

  const discovery = context === 'discovery';
  return <div ref={root} onClick={recordOpen} className={compact ? 'feature-controls' : 'poster-interaction'} data-context={context}>
    {!hidden && children}
    {hidden && <div className="poster-feedback" role="status">
      {hiddenFromCollection ? 'Hidden from this generated collection; other recommendations and your taste were unchanged.' :
        skipped ? 'Skipped for this view; your taste was not changed.' : pending ? 'Saving…' : 'Updated'}
      {hiddenFromCollection && <IconButton label="Restore to collection" disabled={pending} onClick={restoreToCollection}><FiRotateCcw /></IconButton>}
      {skipped && <IconButton label="Undo skip" onClick={() => { setHidden(false); setSkipped(false); }}><FiRotateCcw /></IconButton>}
      {undo && <IconButton label="Undo" onClick={revert} disabled={pending}><FiRotateCcw /></IconButton>}</div>}
    {!hidden && <div className="poster-actions" aria-label={`Actions for ${title}`}>
      {compact && reason && <IconButton label="Why this pick?" onClick={() => dialog.current?.showModal()}><FiInfo /></IconButton>}
      {context === 'rewatch' && viewed
        ? <Link className="cinema-icon-button" title="Log a rewatch" data-tooltip="Log a rewatch"
          aria-label="Log a rewatch" href={`/quick-add?title=${id}&rewatch=1`}><FiRepeat /></Link>
        : <IconButton label={viewed ? 'Previously watched' : 'Mark as watched'} pressed={viewed}
          disabled={pending || viewed} onClick={markWatched}><FiCheckCircle fill={viewed ? 'currentColor' : 'none'} /></IconButton>}
      {discovery || context === 'rewatch' ? <IconButton label={discovery ? 'Not interested' : 'Dismiss revisit suggestion'}
        disabled={pending} onClick={() => act('interested', 'off', true)}><FiX /></IconButton> :
        null}
      <RatingEditor mediaId={id} title={title} kind={kind}
        rating={rating ?? null} ratingUpdatedAt={ratingUpdatedAt} viewingStatus={viewingStatus}
        openRequest={watchedRatingRequest} requestIntent="watched"
        onConfirmed={() => setViewed(true)} />
      {context === 'rewatch'
        ? <IconButton label={queued ? 'Remove from revisit queue' : 'Add to revisit queue'} pressed={queued}
          disabled={pending} onClick={() => act('wantsToRewatch', queued ? 'off' : 'on')}><FiBookmark fill={queued ? 'currentColor' : 'none'} /></IconButton>
        : <IconButton label={bookmarked ? 'Remove from watchlist' : 'Add to watchlist'} pressed={bookmarked}
          disabled={pending} onClick={() => act('watchlist', bookmarked ? 'off' : 'on', discovery || context === 'watchlist')}><FiBookmark fill={bookmarked ? 'currentColor' : 'none'} /></IconButton>}
      <IconButton label="More actions" onClick={() => dialog.current?.showModal()}><FiMoreHorizontal /></IconButton>
    </div>}
    {!hidden && undo && <IconButton label="Undo" disabled={pending} onClick={revert}><FiRotateCcw /></IconButton>}
    {notice && <span className="cinema-feedback" role="alert">{notice}</span>}
    {watchedUndoMutationId && <UndoInteractionMutationButton mutationId={watchedUndoMutationId}
      onUndone={() => { setWatchedUndoMutationId(null); setViewed(false); }} />}
    <dialog ref={dialog} className="cinema-card-dialog" aria-label={`Actions for ${title}`}>
      <div className="section-head"><strong>{title}</strong><form method="dialog">
        <button className="cinema-icon-button" aria-label="Close actions" title="Close actions"><FiX /></button>
      </form></div>
      {reason && <p><FiInfo aria-hidden="true" /> {reason}</p>}
      <Link href={`/quick-add?title=${id}`}>Rate, react, or log activity</Link>
      {viewed && <Link href={`/quick-add?title=${id}&rewatch=1`}>Log a rewatch</Link>}
      <Link href={`/catalog/${id}`} prefetch={false}>Details and collections</Link>
      <Link href={`/catalog/${id}#similar`} prefetch={false}>Find similar titles</Link>
      {generatedCollectionId && generatedCollectionType && <button type="button" className="cinema-text-link" disabled={pending}
        onClick={hideFromCollection}>Hide from this {generatedCollectionType === 'mix' ? 'mix' : 'Smart Watchlist'}</button>}
      {context === 'discovery' && <button type="button" className="cinema-text-link" onClick={() => {
        setSkipped(true); setHidden(true); dialog.current?.close();
      }}>Skip this card</button>}
      {featureOptions.length > 0 && <section className="card-taste-feedback">
        <p>These controls use this title’s catalog genres, stories and creators.</p>
        <div className="cinema-row">
          <button type="button" className="cinema-button" disabled={pending} onClick={() => steerTaste('more', featureOptions)}>More like this</button>
          <button type="button" className="cinema-button" disabled={pending} onClick={() => steerTaste('less', featureOptions)}>Less like this</button>
        </div>
        {rating != null && <details><summary className="cinema-text-link">Tell Watchify what you liked</summary>
          <div className="taste-feature-feedback">
            {featureOptions.map(option => {
              const key = `${option.dimension}:${option.value}`;
              const checked = selectedFeatures.includes(key);
              return <label key={key}>
                <input type="checkbox" checked={checked} disabled={pending} onChange={() => setSelectedFeatures(current =>
                  checked ? current.filter(item => item !== key) : [...current, key])} />
                <span>{option.value}</span><small>{option.dimension}</small>
              </label>;
            })}
            <button type="button" className="cinema-button primary" disabled={pending || !selectedFeatures.length}
              onClick={() => steerTaste('more', featureOptions.filter(option => selectedFeatures.includes(`${option.dimension}:${option.value}`)))}>
              {pending ? 'Saving…' : 'Save selected traits'}
            </button>
          </div>
        </details>}
      </section>}
      {rating != null && <button type="button" className="cinema-text-link" disabled={pending}
        onClick={() => act('tasteExcluded', excludedFromTaste ? 'off' : 'on')}>
        {excludedFromTaste ? 'Include this rating in Cinema DNA' : 'Exclude this rating from Cinema DNA'}
      </button>}
      <button type="button" className="cinema-text-link" disabled={pending}
        onClick={() => act('snooze', snoozed ? 'off' : 'on', !snoozed)}>
        {snoozed ? 'Clear 30-day snooze' : 'Not right now · Snooze for 30 days'}
      </button>
    </dialog>
  </div>;
}
