'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { askWatchify, type AskWatchifyResult } from '@/lib/cinema/ask-watchify';

const initial: AskWatchifyResult = { message: '' };

export function AskWatchify() {
  const [result, submit, pending] = useActionState(askWatchify, initial);
  return <section className="ask-watchify">
    <p>Ask about saved taste or local titles. Answers use local evidence; no external model is required.</p>
    <form className="cinema-stack" action={submit}>
      <label>What would you like to know?
        <textarea name="prompt" required minLength={5} maxLength={400} rows={3}
          placeholder="Why this title? Compare two creators, or find adventure films under 120 minutes." />
      </label>
      <button className="cinema-button primary" type="submit" disabled={pending}>{pending ? 'Checking your cinema…' : 'Ask Watchify'}</button>
    </form>
    {result.message && <div className="ask-watchify-answer" role={result.error ? 'alert' : 'status'}>
      <p>{result.message}</p>
      {result.evidence?.length ? <ul>{result.evidence.map(item => <li key={item}>{item}</li>)}</ul> : null}
      {result.items?.length ? <ul>{result.items.map(item => <li key={item.id}>
        <Link className="cinema-text-link" href={`/catalog/${item.id}`}>{item.title}</Link>{item.reason ? ` · ${item.reason}` : ''}
      </li>)}</ul> : null}
    </div>}
  </section>;
}
