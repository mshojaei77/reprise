'use client';

import { useMemo, useState } from 'react';
import { useActionState } from 'react';
import { savePersonalTopTen, type Feedback } from '@/lib/cinema/actions';

type TopTenCandidate = { id: string; title: string; year: number | null; kind: string; rating: number | null };

export function PersonalTopTenEditor({ candidates, initial }: {
  candidates: TopTenCandidate[];
  initial: Array<{ mediaId: string; position: number; rating: number | null }>;
}) {
  const [mediaIds, setMediaIds] = useState(() => initial.slice(0, 10).map(item => item.mediaId));
  const [toAdd, setToAdd] = useState('');
  const [result, submit, pending] = useActionState(savePersonalTopTen, { message: '' } satisfies Feedback);
  const byId = useMemo(() => new Map(candidates.map(item => [item.id, item])), [candidates]);
  const available = candidates.filter(item => !mediaIds.includes(item.id));

  function move(index: number, direction: -1 | 1) {
    setMediaIds(current => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  return <form className="personal-top-ten-editor" action={submit}>
    <input type="hidden" name="mediaIds" value={JSON.stringify(mediaIds)} />
    <p>Choose up to ten titles from your rated or favorited library. Reorder them here; the order stays yours.</p>
    <div className="top-ten-add-row">
      <label>Add a title<select value={toAdd} onChange={event => setToAdd(event.target.value)} disabled={mediaIds.length >= 10}>
        <option value="">Choose a title…</option>
        {available.map(item => <option key={item.id} value={item.id}>{item.title}{item.year ? ` · ${item.year}` : ''}
          {item.rating !== null ? ` · ${item.rating}/10` : ''}</option>)}
      </select></label>
      <button className="cinema-button" type="button" disabled={!toAdd || mediaIds.length >= 10}
        onClick={() => { setMediaIds(current => current.length < 10 && toAdd ? [...current, toAdd] : current); setToAdd(''); }}>
        Add title
      </button>
    </div>
    {mediaIds.length ? <ol className="personal-top-ten-order">{mediaIds.map((id, index) => {
      const item = byId.get(id);
      return <li key={id}>
        <strong className="top-ten-editor-rank">{index + 1}</strong>
        <span className="top-ten-editor-title">{item?.title ?? 'Unavailable title'}
          <small>{[item?.year, item?.kind, item?.rating != null ? `${item.rating}/10` : null].filter(Boolean).join(' · ')}</small>
        </span>
        <button type="button" className="cinema-icon-button" aria-label={`Move ${item?.title ?? 'title'} up`}
          disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
        <button type="button" className="cinema-icon-button" aria-label={`Move ${item?.title ?? 'title'} down`}
          disabled={index === mediaIds.length - 1} onClick={() => move(index, 1)}>↓</button>
        <button type="button" className="cinema-icon-button" aria-label={`Remove ${item?.title ?? 'title'}`}
          onClick={() => setMediaIds(current => current.filter(value => value !== id))}>×</button>
      </li>;
    })}</ol> : <p className="cinema-meta">Your custom Top 10 is empty. Add a title to start your order.</p>}
    <div className="cinema-row">
      <button className="cinema-button primary" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save Top 10'}</button>
      {result.message && <span className="cinema-feedback" role={result.error ? 'alert' : 'status'}>{result.message}</span>}
    </div>
  </form>;
}
