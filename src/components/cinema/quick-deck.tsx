'use client';

import { SafeImage } from '@/components/cinema/safe-image';
import Link from 'next/link';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { FiArrowLeft, FiArrowRight, FiBookmark, FiCheck, FiRotateCcw, FiSkipForward, FiX } from 'react-icons/fi';
import { reviewHistoryCard, undoHistoryCard, undoInteractionMutation, type Feedback } from '@/lib/cinema/actions';
import { IconButton, sendFeedback, undoFeedback } from './card-actions';
import { RatingEditor } from './rating-editor';

export type DeckTitle = { id: string; title: string; synopsis?: string | null; backdrop?: string | null; year: number | null; type: string; image: string | null; fallbackImages?: Array<string | null | undefined>;
  rating?: number | null; ratingUpdatedAt?: Date | null; viewingStatus?: 'started' | 'paused' | 'finished' | 'abandoned' | null;
  kind?: 'movie' | 'series' | 'season' | 'episode'; externalId?: string };
type Choice = 'left' | 'right' | 'watched' | 'skip';
type Review = { choice: Choice; undo?: () => Promise<{ error?: boolean }> };

export function QuickDeck({ cards, history, buildTaste = false, next }: { cards: DeckTitle[]; history: boolean; buildTaste?: boolean; next: string }) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [offset, setOffset] = useState(0);
  const [watchedRatingRequest, setWatchedRatingRequest] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const locked = useRef(false);
  const card = cards[reviews.length];
  const third = cards[reviews.length + 2];
  const upcoming = cards[reviews.length + 1];
  const left = history ? 'Exclude from history review' : 'Not interested';
  const right = history ? 'Confirm previously watched' : 'Save to watchlist';

  async function choose(choice: Choice) {
    if (!card || locked.current) return;
    if (!history && choice === 'watched') {
      setWatchedRatingRequest(request => request + 1);
      return;
    }
    const advance = (review: Review) => setReviews(current => [...current, review]);
    setNotice('');
    if (choice === 'skip') { advance({ choice }); return; }
    locked.current = true;
    setPending(true);
    advance({ choice });
    try {
      let undo: Review['undo'];
      if (history && card.externalId) {
        const externalId = card.externalId;
        const result = await reviewHistoryCard(externalId, choice === 'left' ? 'exclude-selected' : 'confirm-selected');
        if (result.error) throw new Error();
        const batch = result.batchId;
        undo = batch ? () => undoHistoryCard(batch) : () => reviewHistoryCard(externalId, 'restore-selected');
      } else {
        const [name, value] = choice === 'left' ? ['interested', 'off'] :
          choice === 'right' ? ['watchlist', 'on'] : ['alreadyWatched', 'on'];
        const result = await sendFeedback(card.id, name, value);
        const eventId = result.undoEventId;
        if (result.error || !eventId) throw new Error();
        undo = () => undoFeedback(eventId);
      }
      setReviews(current => [...current.slice(0, -1), { choice, undo }]);
      setNotice(choice === 'left' ? (history ? 'Excluded from review' : 'Dismissed') :
        choice === 'right' && !history ? 'Saved to watchlist' : 'Confirmed · date unknown');
    } catch {
      setReviews(current => current.slice(0, -1));
      setNotice('Couldn’t save. Your card is back; try again.');
    } finally { locked.current = false; setPending(false); }
  }

  function recordWatched(result: Feedback) {
    if (!result.undoMutationId) return;
    const mutationId = result.undoMutationId;
    setReviews(current => [...current, {
      choice: 'watched',
      undo: async () => {
        const form = new FormData();
        form.set('mutationId', mutationId);
        return undoInteractionMutation({ message: '' }, form);
      },
    }]);
    setNotice(result.message);
  }

  async function undo() {
    const last = reviews.at(-1);
    if (!last || locked.current) return;
    locked.current = true;
    setPending(true);
    try {
      const result = await last.undo?.();
      if (result?.error) throw new Error();
      setReviews(current => current.slice(0, -1));
      setNotice('Undone');
    } catch { setNotice('Couldn’t undo. Try again.'); }
    finally { locked.current = false; setPending(false); }
  }

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], dialog'))) return;
      const key = event.key.toLowerCase();
      if (!['arrowleft', 'arrowright', 'w', 's', 'z'].includes(key)) return;
      event.preventDefault();
      if (key === 'z') void undo();
      else void choose(key === 'arrowleft' ? (history ? 'skip' : 'left') :
        key === 'arrowright' ? 'right' : key === 'w' ? 'watched' : 'skip');
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  });

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    const x = event.clientX - start.current.x;
    const y = event.clientY - start.current.y;
    if (Math.abs(x) > Math.abs(y)) setOffset(x);
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    const origin = start.current;
    start.current = null;
    setOffset(0);
    if (!origin) return;
    const x = event.clientX - origin.x;
    const y = event.clientY - origin.y;
    if (Math.abs(x) < 70 || Math.abs(x) < 1.4 * Math.abs(y)) return;
    void choose(x > 0 ? 'right' : history ? 'skip' : 'left');
  }

  const last = reviews.at(-1);
  const lastCard = cards[reviews.length - 1];
  return <section className="quick-deck" aria-label="Quick Add cards">
    {card?.backdrop && <div className="deck-light"><SafeImage alt="" src={card.backdrop} mediaId={card.id}
      assetType="backdrop" fill unoptimized sizes="90vw" /></div>}
    {buildTaste && <p className="quick-mode-description">Try a less familiar title, then rate it or use the title actions to steer your taste.</p>}
    {card ? <>
      <div className="quick-stage">
      <div className="quick-swipe-hint left" aria-hidden="true"><FiArrowLeft /><strong>{history ? 'Review later' : 'Not interested'}</strong></div>
      <div className="quick-poster-stack">
        {third && <SafeImage alt="" src={third.image ?? third.fallbackImages?.find(Boolean) ?? '/images/poster-fallback.svg'}
          mediaId={third.id} fallbackSources={third.fallbackImages} assetType="poster" queuePriority={3} fill unoptimized sizes="200px" className="quick-next left-card" />}
        {upcoming && <SafeImage alt="" src={upcoming.image ?? upcoming.fallbackImages?.find(Boolean) ?? '/images/poster-fallback.svg'} mediaId={upcoming.id} assetType="poster" queuePriority={2}
          fallbackSources={upcoming.fallbackImages}
          fill unoptimized loading="eager" sizes="320px" className="quick-next" />}
        <div className={`quick-poster${offset ? ' dragging' : ''}`} style={{ transform: `translateX(${offset}px) rotate(${offset / 18}deg)` }}
          onPointerDown={event => {
            if (pending || !event.isPrimary || event.button !== 0) return;
            start.current = { x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }} onPointerMove={move} onPointerUp={release} onPointerCancel={() => { start.current = null; setOffset(0); }}>
          <SafeImage key={card.id} alt="" draggable={false} src={card.image ?? card.fallbackImages?.find(Boolean) ?? '/images/poster-fallback.svg'} mediaId={card.id}
            assetType="poster" queuePriority={0} fallbackSources={card.fallbackImages} fallbackSrc="/images/poster-fallback.svg"
            fill unoptimized loading="eager" sizes="320px" />
          {Math.abs(offset) > 24 && <span className="quick-intent">{offset > 0 ? right : history ? 'Review later' : left}</span>}
        </div>
      </div>
      <div className="quick-swipe-hint right" aria-hidden="true"><FiArrowRight /><strong>{history ? 'Confirm watched' : 'Add to watchlist'}</strong></div>
      </div>
      <div className="quick-title" aria-live="polite">
        <h2><Link href={`/catalog/${card.id}`} prefetch={false}>{card.title}</Link></h2>
        <p>{[card.year, card.type, card.rating && `${card.rating}/10`].filter(Boolean).join(' · ')}</p>
        {card.synopsis && <p className="quick-synopsis">{card.synopsis}</p>}
      </div>
    </> : <div className="quick-title"><h2>{reviews.length ? 'You’re all caught up' : 'No titles ready to review'}</h2>
      {reviews.length > 0 && <p>{reviews.length} reviewed · {reviews.filter(item => item.choice === 'watched' || history && item.choice === 'right').length} confirmed · {reviews.filter(item => !history && item.choice === 'right').length} saved · {reviews.filter(item => item.choice === 'left').length} {history ? 'excluded' : 'dismissed'}</p>}
      <div className="cinema-row"><Link className="cinema-button primary" href={next}>Continue exploring</Link>
        <Link className="cinema-button" href="/">Home</Link></div></div>}
    {card && <div className="quick-primary-actions">
      <button type="button" className="quick-primary-action secondary" disabled={!card || pending} onClick={() => choose('left')}>
        <FiX aria-hidden="true" />{history ? 'Exclude from review' : 'Not interested'}</button>
      {!history && <button type="button" className="quick-primary-action secondary" disabled={!card || pending} onClick={() => choose('watched')}>
        <FiCheck aria-hidden="true" />Already watched</button>}
      <button type="button" className="quick-primary-action primary" disabled={!card || pending} onClick={() => choose('right')}>
        {history ? <FiCheck aria-hidden="true" /> : <FiBookmark aria-hidden="true" />}{history ? 'Confirm watched' : 'Add to watchlist'}</button>
    </div>}
    {card && <div className="quick-secondary-actions">
      <IconButton label="Skip" disabled={!card || pending} onClick={() => choose('skip')}><FiSkipForward /></IconButton>
      <IconButton label="Undo" disabled={!reviews.length || pending} onClick={undo}><FiRotateCcw /></IconButton>
      {card && !history && <RatingEditor mediaId={card.id} title={card.title} kind={card.kind ?? 'movie'}
        rating={card.rating ?? null} ratingUpdatedAt={card.ratingUpdatedAt} viewingStatus={card.viewingStatus}
        openRequest={watchedRatingRequest} requestIntent="watched" triggerLabel={`Rate ${card.title}`}
        onConfirmed={recordWatched} />}
      {card && !history && <Link className="quick-secondary-link" href={`/quick-add?title=${card.id}`}>Rate</Link>}
      {card && <Link className="quick-secondary-link" href={`/catalog/${card.id}`} prefetch={false}>View details</Link>}
    </div>}
    {card && <p className="cinema-meta quick-key-hints" aria-label="Keyboard shortcuts">
      {history ? '← Review later · → Confirm watched · W Confirm · S Skip · Z Undo'
        : '← Not interested · → Save · W Watched · S Skip · Z Undo'}
    </p>}
    <p className="quick-notice" role="status">{notice || (pending ? 'Saving…' : `${reviews.length} reviewed`)}</p>
    {!history && !pending && last?.choice === 'watched' && lastCard &&
      <Link className="cinema-text-link" href={`/quick-add?title=${lastCard.id}`}>Rate {lastCard.title}</Link>}
  </section>;
}
