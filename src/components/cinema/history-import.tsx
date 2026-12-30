'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { reconcileHistoryImport, undoHistoryConfirmationBatch, type Feedback } from '@/lib/cinema/actions';

type Decision = 'reviewing' | 'confirmed_unknown_dates' | 'excluded';
type ImportRow = {
  externalId: string;
  mediaId: string | null;
  rating: number;
  ratedAt: string;
  title: string;
  status: string;
  decision: Decision;
};
type Batch = { id: string; createdAt: Date; count: number };

function decisionLabel(decision: Decision) {
  if (decision === 'confirmed_unknown_dates') return 'Viewed · date unknown';
  if (decision === 'excluded') return 'Excluded';
  return 'Not confirmed';
}

export function HistoryImportControls({ provider, rows }: {
  provider: string;
  rows: ImportRow[];
}) {
  const [result, submit, pending] = useActionState(reconcileHistoryImport, { message: '' } satisfies Feedback);

  return <form className="cinema-panel" action={submit}>
    <input type="hidden" name="provider" value={provider} />
    <div className="section-head">
      <div><h2>Review imported ratings</h2>
        <p>Ratings are not proof of a viewing. Confirm only titles you remember watching.</p></div>
      <span className="cinema-meta">Select titles below</span>
    </div>
    {rows.length ? <div className="history-import-list" role="region" aria-label="Imported titles" tabIndex={0}>
      {rows.map(row => <label className="history-import-row" key={row.externalId}>
        <input type="checkbox" name="externalId" value={row.externalId}
          aria-label={`Select ${row.title}`} />
        <span className="history-import-title">
          {row.mediaId ? <Link className="cinema-text-link" href={`/catalog/${row.mediaId}`} prefetch={false}>{row.title}</Link> : row.title}
          <small>{row.externalId}{row.mediaId ? '' : ' · no catalog match'}</small>
        </span>
        <span className="history-import-rating">{row.rating}/10 <small>rated {row.ratedAt.slice(0, 10)}</small></span>
        <span className={`history-import-decision ${row.decision}`}>
          {decisionLabel(row.decision)}
        </span>
      </label>)}
    </div> : <p>No imported ratings match this search.</p>}
    <div className="cinema-row history-import-actions">
      <button className="cinema-button primary" name="operation" value="confirm-selected"
        disabled={pending}>Confirm selected · date unknown</button>
      <button className="cinema-button" name="operation" value="exclude-selected"
        disabled={pending}>Exclude selected</button>
      <button className="cinema-button" name="operation" value="restore-selected"
        disabled={pending}>Restore selected to review</button>
      <button className="cinema-button" name="operation" value="confirm-all" disabled={pending}>
        Confirm all remaining · date unknown
      </button>
      <button className="cinema-button" name="operation" value="ratings-only" disabled={pending}>
        Keep ratings only
      </button>
    </div>
    <p className="cinema-meta">“Keep ratings only” does not change any viewing history. Imported ratings and rating dates are never rewritten.</p>
    {result.message && <p className="cinema-feedback" role={result.error ? 'alert' : 'status'}>{result.message}</p>}
    </form>;
}

function UndoBatch({ batch, provider }: { batch: Batch; provider: string }) {
  const [result, submit, pending] = useActionState(undoHistoryConfirmationBatch, { message: '' } satisfies Feedback);
  return <form className="history-import-batch" action={submit}>
    <input type="hidden" name="provider" value={provider} />
    <input type="hidden" name="batchId" value={batch.id} />
    <div><strong>{batch.count} title{batch.count === 1 ? '' : 's'}</strong>
      <span className="cinema-meta"> confirmed {batch.createdAt.toISOString().slice(0, 16).replace('T', ' ')} UTC</span>
    </div>
    <button className="cinema-button" name="operation" value="undo-batch" disabled={pending}>
      {pending ? 'Undoing…' : 'Undo this batch'}
    </button>
    {result.message && <p className="cinema-feedback" role={result.error ? 'alert' : 'status'}>{result.message}</p>}
  </form>;
}

export function HistoryImportBatches({ batches, provider }: { batches: Batch[]; provider: string }) {
  return batches.length
    ? <div className="history-import-batches">{batches.map(batch => <UndoBatch key={batch.id} batch={batch} provider={provider} />)}</div>
    : <p>No active confirmation batches.</p>;
}
