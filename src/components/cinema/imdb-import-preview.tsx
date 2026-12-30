'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { FiDownload } from 'react-icons/fi';

type AffectedRow = {
  titleId: string | null;
  imdbTitleId: string | null;
  imdbUrl: string | null;
  title: string;
  year: number | null;
  kind: string | null;
  operation: string;
  previousSourceRating: number | null;
  currentRating: number | null;
  incomingRating: number | null;
  localEditOverwritten: boolean;
  localOnlyPreserved: boolean;
};

type ImportPreview = {
  operationId: string;
  stateFingerprint: string;
  mode: 'complete' | 'partial';
  fileRows: number;
  validRatings: number;
  reconciliation: {
    additions: number; updates: number; removals: number; restorations: number; unchanged: number;
    localEditsOverwritten: number; localOnlyPreserved: number; outOfScopePreserved: number;
  };
  identityConflicts: number;
  unresolvedCount: number;
  affected: AffectedRow[];
  totalAffected: number;
  truncated: boolean;
  unresolved: Array<{ imdbTitleId: string; title: string; year: number | null; reason: string; conflict: boolean }>;
  unresolvedTruncated: boolean;
};

function quoteCsv(value: string | number | null) {
  const raw = value === null ? '' : String(value);
  return `"${raw.replaceAll('"', '""')}"`;
}

function downloadPreview(rows: AffectedRow[]) {
  const columns = ['title', 'year', 'media_format', 'change_type', 'last_imported_imdb_rating',
    'current_watchify_rating', 'desired_action', 'change_origin', 'imdb_title_id', 'imdb_url'];
  const content = [columns.join(','), ...rows.map(row => [
    row.title, row.year, row.kind, row.operation, row.previousSourceRating, row.currentRating,
    row.operation === 'remove' ? 'Remove rating'
      : row.localOnlyPreserved ? 'Preserve local rating'
        : row.operation === 'preserve-out-of-scope' ? 'Preserve other-source rating'
          : row.incomingRating === null ? 'Preserve current state' : `Set rating to ${row.incomingRating}/10`,
    row.localOnlyPreserved ? 'Local-only Watchify rating'
      : row.operation === 'preserve-out-of-scope' ? 'Other rating import'
        : row.localEditOverwritten ? 'IMDb replaces a local edit' : 'IMDb import',
    row.imdbTitleId, row.imdbUrl,
  ].map(quoteCsv).join(','))].join('\r\n') + '\r\n';
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'watchify-imdb-import-preview.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ImdbImportPreview() {
  const router = useRouter();
  const [mode, setMode] = useState<'partial' | 'complete'>('partial');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const matchingRows = useMemo(() => {
    if (!preview) return [];
    const needle = query.trim().toLocaleLowerCase('en-US');
    return needle ? preview.affected.filter(row => row.title.toLocaleLowerCase('en-US').includes(needle) ||
      (row.imdbTitleId ?? '').toLocaleLowerCase('en-US').includes(needle)) : preview.affected;
  }, [preview, query]);
  const pageSize = 100;
  const pageCount = Math.max(1, Math.ceil(matchingRows.length / pageSize));
  const visibleRows = matchingRows.slice(page * pageSize, (page + 1) * pageSize);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = (new FormData(form).get('file'));
    if (!(file instanceof File)) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const request = new FormData();
      request.set('file', file);
      request.set('mode', mode);
      const response = await fetch('/api/imdb/import/preview', { method: 'POST', body: request });
      const result = await response.json() as ImportPreview & { error?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? 'Could not preview this file.');
      setPreview(result);
      setPreviewFile(file);
      setQuery('');
      setPage(0);
      setNotice(`Read-only preview ready for ${result.validRatings.toLocaleString()} ratings.`);
    } catch (caught) {
      setPreview(null);
      setPreviewFile(null);
      setError(caught instanceof Error ? caught.message : 'Could not preview this IMDb export.');
    } finally {
      setPending(false);
    }
  }

  async function applyImport() {
    if (!preview || !previewFile || pending || preview.truncated || preview.identityConflicts > 0) return;
    const summary = preview.reconciliation;
    const accepted = window.confirm(
      `Apply this ${preview.mode} IMDb snapshot?\n\n` +
      `${summary.additions} additions · ${summary.updates} updates · ${summary.restorations} restorations · ` +
      `${summary.removals} removals · ${summary.localEditsOverwritten} local edits replaced.\n\n` +
      (preview.mode === 'complete'
        ? 'This complete snapshot can remove previously imported ratings that are absent from the file.'
        : 'This partial snapshot will preserve ratings omitted from the file.'),
    );
    if (!accepted) return;

    setPending(true);
    setError('');
    setNotice('Applying the reviewed snapshot…');
    try {
      const request = new FormData();
      request.set('file', previewFile);
      request.set('mode', preview.mode);
      request.set('operationId', preview.operationId);
      request.set('stateFingerprint', preview.stateFingerprint);
      request.set('confirmComplete', preview.mode === 'complete' ? 'true' : 'false');
      const response = await fetch('/api/imdb/import/apply', { method: 'POST', body: request });
      const result = await response.json() as { error?: string; ratingsApplied?: number; snapshotStatus?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? 'Could not apply this import.');
      setPreview(null);
      setPreviewFile(null);
      setNotice(`Import ${result.snapshotStatus === 'already applied' ? 'was already applied' : 'applied'}; ` +
        `${(result.ratingsApplied ?? 0).toLocaleString()} rating${result.ratingsApplied === 1 ? '' : 's'} changed.`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not apply this IMDb import.');
    } finally {
      setPending(false);
    }
  }

  return <section className="cinema-panel" aria-labelledby="imdb-import-preview-heading">
    <h2 id="imdb-import-preview-heading">Preview an IMDb ratings import</h2>
    <p>Upload an IMDb ratings CSV to review changes before applying it. Partial snapshots never remove ratings. Complete snapshots only show removals when every record has a safe identity.</p>
    <form className="cinema-form imdb-import-preview-form" onSubmit={event => void submit(event)}>
      <label>IMDb ratings CSV<input type="file" name="file" accept=".csv,text/csv" required disabled={pending} /></label>
      <label>Snapshot type<select value={mode} onChange={event => setMode(event.target.value as 'partial' | 'complete')} disabled={pending}>
        <option value="partial">Partial · preserve ratings omitted from this file</option>
        <option value="complete">Complete · this file represents the whole IMDb ratings list</option>
      </select></label>
      <button className="cinema-button primary" type="submit" disabled={pending}>
        {pending ? 'Reviewing…' : 'Review import'}
      </button>
    </form>
    {error && <p className="cinema-feedback" role="alert">{error}</p>}
    {notice && <p className="cinema-feedback" role="status">{notice}</p>}
    {preview && <div className="imdb-import-preview-results">
      {preview.mode === 'complete' && <p className="cinema-meta">Complete snapshot preview. Review every proposed removal and conflict before applying.</p>}
      <div className="imdb-sync-summary" aria-label="IMDb import preview summary">
        <div><strong>{preview.validRatings}</strong><span>Valid ratings</span></div>
        <div><strong>{preview.reconciliation.additions}</strong><span>New</span></div>
        <div><strong>{preview.reconciliation.updates}</strong><span>Updated</span></div>
        <div><strong>{preview.reconciliation.restorations}</strong><span>Restored</span></div>
        <div><strong>{preview.reconciliation.removals}</strong><span>Removed</span></div>
        <div><strong>{preview.reconciliation.unchanged}</strong><span>Unchanged</span></div>
        <div><strong>{preview.reconciliation.localEditsOverwritten}</strong><span>Local edits replaced</span></div>
        <div><strong>{preview.reconciliation.localOnlyPreserved}</strong><span>Local-only preserved</span></div>
      </div>
      {(preview.identityConflicts > 0 || preview.unresolvedCount > 0) && <p className="cinema-feedback" role="status">
        {preview.identityConflicts} identity conflict{preview.identityConflicts === 1 ? '' : 's'} · {preview.unresolvedCount} unmatched record{preview.unresolvedCount === 1 ? '' : 's'}.
        {' '}A conflicting complete preview will not infer removals.
      </p>}
      {preview.truncated && <p className="cinema-feedback" role="status">The in-app list is capped at 5,000 affected rows, so applying is disabled until the full preview can be reviewed.</p>}
      <div className="imdb-sync-toolbar">
        <label>Find affected title<input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }}
          placeholder="Title or IMDb ID" /></label>
        <button type="button" className="cinema-button" disabled={!preview.affected.length}
          onClick={() => downloadPreview(preview.affected)}><FiDownload aria-hidden="true" /> Export preview CSV</button>
      </div>
      {preview.truncated && <p className="cinema-meta">The in-app list is capped at 5,000 affected rows. Use the local importer for the full preview.</p>}
      {visibleRows.length ? <div className="cinema-table-wrap"><table className="cinema-table">
        <thead><tr><th>Title</th><th>IMDb</th><th>Change</th><th>IMDb rating</th><th>Watchify rating</th></tr></thead>
        <tbody>{visibleRows.map((row, index) => <tr key={`${row.imdbTitleId ?? row.titleId}:${row.operation}:${index}`}>
          <th scope="row">{row.title}{row.year ? ` (${row.year})` : ''}</th>
          <td>{row.imdbUrl ? <a href={row.imdbUrl} target="_blank" rel="noopener noreferrer">Open title</a> : 'Match unavailable'}</td>
          <td>{row.operation}{row.localEditOverwritten ? ' · replaces a local edit' : ''}{row.localOnlyPreserved ? ' · preserved' : ''}</td>
          <td>{row.incomingRating === null ? row.operation === 'remove' ? 'Removed' : '—' : `${row.incomingRating}/10`}</td>
          <td>{row.currentRating === null ? 'Unrated' : `${row.currentRating}/10`}</td>
        </tr>)}</tbody>
      </table></div> : <p className="cinema-meta">No affected title matches this search.</p>}
      {pageCount > 1 && <div className="cinema-row" aria-label="Preview page controls">
        <button type="button" className="cinema-button" disabled={page === 0} onClick={() => setPage(current => current - 1)}>Previous</button>
        <span>Page {page + 1} of {pageCount}</span>
        <button type="button" className="cinema-button" disabled={page + 1 >= pageCount} onClick={() => setPage(current => current + 1)}>Next</button>
      </div>}
      {preview.unresolved.length > 0 && <details className="cinema-panel">
        <summary>Unmatched records and identity conflicts ({preview.unresolvedCount + preview.identityConflicts})</summary>
        <ul>{preview.unresolved.map(item => <li key={item.imdbTitleId}>
          {item.title}{item.year ? ` (${item.year})` : ''} · {item.imdbTitleId} · {item.conflict ? 'Identity conflict' : 'No canonical match'}
          <span className="cinema-meta"> · {item.reason}</span>
        </li>)}</ul>
        {preview.unresolvedTruncated && <p className="cinema-meta">Only the first 1,000 unmatched records are shown.</p>}
      </details>}
      <div className="cinema-row imdb-import-actions">
        <button type="button" className="cinema-button primary" disabled={pending || preview.truncated || preview.identityConflicts > 0}
          onClick={() => void applyImport()}>{pending ? 'Applying…' : 'Apply authoritative import'}</button>
        <button type="button" className="cinema-button" disabled={pending} onClick={() => {
          setPreview(null); setPreviewFile(null); setNotice('Import preview cancelled; no ratings were changed.'); setError('');
        }}>Cancel</button>
      </div>
      <p className="cinema-meta">The server applies this exact file only if ratings, viewing status, and IMDb identity mappings still match the revision-bound preview.</p>
    </div>}
  </section>;
}
