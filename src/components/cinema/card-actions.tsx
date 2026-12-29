'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { FiBookmark, FiCheckCircle, FiInfo, FiMoreHorizontal, FiRepeat, FiRotateCcw, FiStar, FiX } from 'react-icons/fi';
import { saveCardFeedback, undoCardFeedback } from '@/lib/cinema/actions';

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

export function CardActions({ id, title, context, watched, saved, revisit, rating, reason, children, compact = false }: {
  id: string; title: string; context: CardContext; watched: boolean; saved: boolean;
  revisit: boolean; rating?: number | null; reason?: string; children?: ReactNode; compact?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [bookmarked, setBookmarked] = useState(saved);
  const [viewed, setViewed] = useState(watched);
  const [queued, setQueued] = useState(revisit);
  const [hidden, setHidden] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [undo, setUndo] = useState<{ id: string; restore: () => void }>();

  async function act(name: string, value: string, hide = false) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setNotice('');
    const restore = () => { setBookmarked(bookmarked); setViewed(viewed); setQueued(queued); setHidden(hidden); };
    if (name === 'watchlist') setBookmarked(value === 'on');
    if (name === 'alreadyWatched') setViewed(true);
    if (name === 'wantsToRewatch') setQueued(value === 'on');
    if (hide) setHidden(true);
    try {
      const result = await sendFeedback(id, name, value);
      if (result.error || !result.undoEventId) throw new Error();
      setUndo({ id: result.undoEventId, restore });
    } catch {
      restore();
      setNotice('Couldn’t save. Try again.');
    } finally { lock.current = false; setPending(false); }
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

  const discovery = context === 'discovery';
  return <div className={compact ? 'feature-controls' : 'poster-interaction'} data-context={context}>
    {!hidden && children}
    {hidden && <div className="poster-feedback" role="status">{pending ? 'Saving…' : 'Updated'}
      {undo && <IconButton label="Undo" onClick={revert} disabled={pending}><FiRotateCcw /></IconButton>}</div>}
    {!hidden && <div className="poster-actions" aria-label={`Actions for ${title}`}>
      {compact && reason && <IconButton label="Why this pick?" onClick={() => dialog.current?.showModal()}><FiInfo /></IconButton>}
      {context === 'rewatch' && viewed
        ? <Link className="cinema-icon-button" title="Log a rewatch" data-tooltip="Log a rewatch"
          aria-label="Log a rewatch" href={`/quick-add?title=${id}&rewatch=1`}><FiRepeat /></Link>
        : <IconButton label={viewed ? 'Previously watched' : 'Mark as previously watched'} pressed={viewed}
          disabled={pending || viewed} onClick={() => act('alreadyWatched', 'on', discovery)}><FiCheckCircle fill={viewed ? 'currentColor' : 'none'} /></IconButton>}
      {discovery || context === 'rewatch' ? <IconButton label={discovery ? 'Not interested' : 'Dismiss revisit suggestion'}
        disabled={pending} onClick={() => act('interested', 'off', true)}><FiX /></IconButton> :
        context === 'library' && <Link className="cinema-icon-button" href={`/quick-add?title=${id}`}
          aria-label={rating == null ? 'Rate title' : `Edit rating, ${rating} out of 10`}
          title="Edit rating" data-tooltip="Edit rating"><FiStar /></Link>}
      {context === 'rewatch'
        ? <IconButton label={queued ? 'Remove from revisit queue' : 'Add to revisit queue'} pressed={queued}
          disabled={pending} onClick={() => act('wantsToRewatch', queued ? 'off' : 'on')}><FiBookmark fill={queued ? 'currentColor' : 'none'} /></IconButton>
        : <IconButton label={bookmarked ? 'Remove from watchlist' : 'Add to watchlist'} pressed={bookmarked}
          disabled={pending} onClick={() => act('watchlist', bookmarked ? 'off' : 'on', discovery || context === 'watchlist')}><FiBookmark fill={bookmarked ? 'currentColor' : 'none'} /></IconButton>}
      <IconButton label="More actions" onClick={() => dialog.current?.showModal()}><FiMoreHorizontal /></IconButton>
    </div>}
    {!hidden && undo && <IconButton label="Undo" disabled={pending} onClick={revert}><FiRotateCcw /></IconButton>}
    {notice && <span className="cinema-feedback" role="alert">{notice}</span>}
    <dialog ref={dialog} className="cinema-card-dialog" aria-label={`Actions for ${title}`}>
      <div className="section-head"><strong>{title}</strong><form method="dialog">
        <button className="cinema-icon-button" aria-label="Close actions" title="Close actions"><FiX /></button>
      </form></div>
      {reason && <p><FiInfo aria-hidden="true" /> {reason}</p>}
      <Link href={`/quick-add?title=${id}`}>Rate, react, or log activity</Link>
      {viewed && <Link href={`/quick-add?title=${id}&rewatch=1`}>Log a rewatch</Link>}
      <Link href={`/catalog/${id}`}>Details and collections</Link>
      <Link href={`/catalog/${id}#similar`}>Find similar titles</Link>
    </dialog>
  </div>;
}
