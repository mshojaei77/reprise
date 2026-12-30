'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FiCopy, FiDownload, FiExternalLink } from 'react-icons/fi';
import {
  acknowledgeRatingSync, undoRatingSyncAcknowledgement, type Feedback,
} from '@/lib/cinema/actions';
import type { ImdbSyncRow } from '@/lib/cinema/rating-sync';
import { RatingEditor } from './rating-editor';
import { SafeImage } from './safe-image';

type StatusFilter = 'all' | 'added-locally' | 'changed-locally' | 'removed-locally' |
  'awaiting-verification' | 'discrepancy' | 'missing-id';
type KindFilter = 'all' | 'movie' | 'series' | 'anime';

const statuses: Array<[StatusFilter, string]> = [
  ['all', 'All'], ['added-locally', 'Added'], ['changed-locally', 'Changed'],
  ['removed-locally', 'Removed'], ['awaiting-verification', 'Awaiting verification'],
  ['discrepancy', 'Sync discrepancy'], ['missing-id', 'Missing IMDb match'],
];

function statusLabel(status: ImdbSyncRow['classification']) {
  return ({
    synced: 'Synced',
    'added-locally': 'Added locally',
    'changed-locally': 'Changed locally',
    'removed-locally': 'Removed locally',
    'awaiting-verification': 'Awaiting verification',
    verified: 'Verified',
    discrepancy: 'IMDb did not match',
    'identity-unresolved': 'IMDb match unavailable',
    'baseline-unknown': 'Baseline unknown',
  })[status];
}

function sourceLabel(source: string | null) {
  if (!source) return 'Watchify';
  if (source.startsWith('imdb')) return 'IMDb import';
  if (source.includes('trakt')) return 'Trakt import';
  if (source.includes('letterboxd')) return 'Letterboxd import';
  if (source.includes('watch-confirmation')) return 'Watch confirmation';
  return 'Watchify edit';
}

function mediaFormat(row: ImdbSyncRow) {
  if (row.sourceType?.toLowerCase().includes('anime')) return 'Anime';
  if (row.kind === 'series') return 'TV show';
  if (row.kind === 'movie') return 'Movie';
  if (row.kind === 'season') return 'Season';
  if (row.kind === 'episode') return 'Episode';
  return 'Unknown';
}

function quoteCsv(value: string | number | null) {
  const raw = value === null ? '' : String(value);
  return `"${raw.replaceAll('"', '""')}"`;
}

function exportRows(rows: ImdbSyncRow[]) {
  const actionable = rows.filter(row => row.desiredAction);
  const headers = [
    'canonical_title_id', 'imdb_title_id', 'imdb_url', 'title', 'release_year', 'media_format',
    'change_type', 'last_imported_imdb_rating', 'current_watchify_rating', 'desired_action',
    'rating_changed_at', 'synchronization_status', 'change_origin',
  ];
  const body = actionable.map(row => [
    row.titleId, row.imdbTitleId,
    row.imdbTitleId ? `https://www.imdb.com/title/${row.imdbTitleId}/` : null,
    row.title, row.year, mediaFormat(row), statusLabel(row.classification),
    row.baselineKnown ? row.baselineRating : 'unknown',
    row.currentRating, row.desiredAction, row.ratingUpdatedAt?.toISOString() ?? null,
    statusLabel(row.classification), sourceLabel(row.currentSource),
  ].map(quoteCsv).join(','));
  return `${headers.join(',')}\r\n${body.join('\r\n')}\r\n`;
}

export function ImdbSyncWorkspace({ rows, latestCompleteImportAt }: {
  rows: ImdbSyncRow[];
  latestCompleteImportAt: Date | null;
}) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Feedback | null>(null);

  const actionable = rows.filter(row => row.desiredAction !== null);
  const summary = {
    added: rows.filter(row => row.classification === 'added-locally').length,
    changed: rows.filter(row => row.classification === 'changed-locally').length,
    removed: rows.filter(row => row.classification === 'removed-locally').length,
    awaiting: rows.filter(row => row.classification === 'awaiting-verification').length,
    discrepancy: rows.filter(row => row.classification === 'discrepancy').length,
  };
  const visibleRows = useMemo(() => rows.filter(row => {
    const matchesStatus = statusFilter === 'all' ||
      statusFilter === 'missing-id' ? (statusFilter === 'all' || !row.imdbTitleId) :
      row.classification === statusFilter;
    const normalized = query.trim().toLocaleLowerCase();
    const matchesQuery = !normalized || row.title.toLocaleLowerCase().includes(normalized) ||
      (row.imdbTitleId ?? '').toLocaleLowerCase().includes(normalized);
    const format = mediaFormat(row);
    const matchesKind = kindFilter === 'all' ||
      kindFilter === 'movie' && format === 'Movie' ||
      kindFilter === 'series' && format === 'TV show' ||
      kindFilter === 'anime' && format === 'Anime';
    const isWorthShowing = statusFilter !== 'all' || row.classification !== 'synced';
    return matchesStatus && matchesQuery && matchesKind && isWorthShowing;
  }), [kindFilter, query, rows, statusFilter]);

  async function markUpdated(mediaIds: string[]) {
    if (pending || !mediaIds.length) return;
    const targets = rows.filter(row => row.titleId && mediaIds.includes(row.titleId) && row.imdbTitleId);
    if (!targets.length) return;
    if (!window.confirm(
      `Record that you manually updated ${targets.length} IMDb item${targets.length === 1 ? '' : 's'}? ` +
      'This does not verify IMDb; a fresh ratings import is still required.',
    )) return;
    setPending(true);
    setNotice(null);
    try {
      const result = await acknowledgeRatingSync(targets.map(row => ({
        mediaId: row.titleId!, revision: row.ratingRevision,
      })));
      setNotice(result);
      if (!result.error) {
        setSelected([]);
        router.refresh();
      }
    } catch {
      setNotice({ message: 'Could not save this acknowledgement.', error: true });
    } finally {
      setPending(false);
    }
  }

  async function undoAcknowledgement(mediaId: string) {
    if (pending) return;
    setPending(true);
    setNotice(null);
    try {
      const result = await undoRatingSyncAcknowledgement(mediaId);
      setNotice(result);
      if (!result.error) router.refresh();
    } finally {
      setPending(false);
    }
  }

  async function copyChanges() {
    const csv = exportRows(actionable);
    if (!actionable.length) {
      setNotice({ message: 'There are no current rating differences to copy.' });
      return;
    }
    try {
      await navigator.clipboard.writeText(csv);
      setNotice({ message: `Copied ${actionable.length} current IMDb change${actionable.length === 1 ? '' : 's'} as CSV text.` });
    } catch {
      setNotice({ message: 'Clipboard access is unavailable in this browser. Use Export changes as CSV instead.', error: true });
    }
  }

  function downloadChanges() {
    const csv = exportRows(actionable);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'watchify-imdb-rating-changes.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return <section className="imdb-sync" aria-labelledby="imdb-sync-heading">
    <header className="imdb-sync-heading">
      <div>
        <p className="cinema-kicker">LIBRARY · MANUAL ACCOUNT SYNC</p>
        <h2 id="imdb-sync-heading">IMDb Sync</h2>
        <p>Changes since your last complete IMDb ratings import. Watchify never edits your IMDb account.</p>
        <p className="cinema-meta">{latestCompleteImportAt
          ? `Last complete import · ${latestCompleteImportAt.toLocaleDateString()}`
          : 'No complete IMDb baseline yet · import a complete ratings export to distinguish additions from unknown titles.'}</p>
      </div>
      <div className="imdb-sync-export">
        <button type="button" className="cinema-button" disabled={!actionable.length} onClick={copyChanges}>
          <FiCopy aria-hidden="true" /> Copy pending changes
        </button>
        <button type="button" className="cinema-button primary" disabled={!actionable.length} onClick={downloadChanges}>
          <FiDownload aria-hidden="true" /> Export changes as CSV
        </button>
      </div>
    </header>

    <div className="imdb-sync-summary" aria-label="Synchronization summary">
      <div><strong>{summary.added}</strong><span>Added</span></div>
      <div><strong>{summary.changed}</strong><span>Changed</span></div>
      <div><strong>{summary.removed}</strong><span>Removed</span></div>
      <div><strong>{summary.awaiting}</strong><span>Awaiting verification</span></div>
      <div><strong>{summary.discrepancy}</strong><span>Import discrepancy</span></div>
    </div>

    <div className="imdb-sync-toolbar">
      <div className="imdb-sync-filters" role="group" aria-label="Filter synchronization changes">
        {statuses.map(([value, label]) => <button key={value} type="button"
          className={statusFilter === value ? 'active' : ''} aria-pressed={statusFilter === value}
          onClick={() => setStatusFilter(value)}>{label}</button>)}
      </div>
      <div className="cinema-row imdb-sync-secondary-filters">
        <label>Format<select value={kindFilter} onChange={event => setKindFilter(event.target.value as KindFilter)}>
          <option value="all">Movies / TV / Anime</option><option value="movie">Movies</option>
          <option value="series">TV shows</option><option value="anime">Anime</option>
        </select></label>
        <label>Find a title<input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Title or IMDb ID" /></label>
      </div>
    </div>

    {selected.length > 0 && <div className="imdb-sync-bulk" role="region" aria-label="Selected IMDb sync items">
      <strong>{selected.length} selected</strong>
      <button type="button" className="cinema-button primary" disabled={pending}
        onClick={() => void markUpdated(selected)}>Updated manually</button>
      <button type="button" className="cinema-button" disabled={pending} onClick={() => setSelected([])}>Clear</button>
    </div>}

    {visibleRows.length ? <div className="imdb-sync-list">
      {visibleRows.map(row => <SyncRow key={`${row.titleId ?? 'unresolved'}:${row.imdbTitleId ?? row.title}`}
        row={row} selected={row.titleId ? selected.includes(row.titleId) : false} pending={pending}
        onSelect={checked => {
          if (!row.titleId) return;
          setSelected(current => checked ? [...new Set([...current, row.titleId!])]
            : current.filter(id => id !== row.titleId));
        }}
        onAcknowledge={() => row.titleId && void markUpdated([row.titleId])}
        onUndo={() => row.titleId && void undoAcknowledgement(row.titleId)} />)}
    </div> : <div className="imdb-sync-empty" role="status">
      <h3>{rows.length ? 'No changes match these filters' : 'No IMDb rating changes to show'}</h3>
      <p>{rows.length ? 'Try another filter or search.' : latestCompleteImportAt
        ? 'Your current Watchify ratings match the imported IMDb baseline.'
        : 'Import a complete IMDb ratings export to establish the comparison baseline.'}</p>
    </div>}
    {notice && <p className="cinema-feedback" role={notice.error ? 'alert' : 'status'}>{notice.message}</p>}
  </section>;
}

function SyncRow({ row, selected, pending, onSelect, onAcknowledge, onUndo }: {
  row: ImdbSyncRow;
  selected: boolean;
  pending: boolean;
  onSelect: (checked: boolean) => void;
  onAcknowledge: () => void;
  onUndo: () => void;
}) {
  const canAcknowledge = Boolean(row.titleId && row.imdbTitleId && row.desiredAction);
  const directUrl = row.imdbTitleId ? `https://www.imdb.com/title/${row.imdbTitleId}/` : null;
  const searchUrl = `https://www.imdb.com/find/?q=${encodeURIComponent(`${row.title}${row.year ? ` ${row.year}` : ''}`)}`;
  const baseline = !row.baselineKnown ? 'Unknown' : row.baselineRating === null ? 'Unrated' : `${row.baselineRating}/10`;
  const current = row.currentRating === null ? 'Rating removed' : `${row.currentRating}/10`;
  const status = statusLabel(row.classification);
  return <article className={`imdb-sync-row status-${row.classification}`}>
    {canAcknowledge && <label className="imdb-sync-select">
      <input type="checkbox" checked={selected} onChange={event => onSelect(event.target.checked)}
        aria-label={`Select ${row.title} for IMDb sync acknowledgement`} />
    </label>}
    <div className="imdb-sync-art">
      <SafeImage src={row.artwork ?? ''} alt="" width={54} height={80} mediaId={row.titleId}
        assetType="poster" fallbackLabel={`${row.title} poster unavailable`} />
    </div>
    <div className="imdb-sync-main">
      <div className="imdb-sync-title-line">
        <h3>{row.title}{row.year ? ` (${row.year})` : ''}</h3>
        <span className="imdb-sync-badge">{status}</span>
      </div>
      <p className="imdb-sync-ratings">
        <span>IMDb import: <strong>{baseline}</strong></span>
        <span>Watchify: <strong>{current}</strong></span>
        <span>Origin: {sourceLabel(row.currentSource)}</span>
      </p>
      {row.classification === 'awaiting-verification' &&
        <p className="cinema-meta">Acknowledged as a manual change. A later IMDb import must verify it.</p>}
      {row.classification === 'identity-unresolved' &&
        <p className="cinema-meta">The import record has no safe canonical title match. No title-page link was inferred.</p>}
    </div>
    <div className="imdb-sync-actions">
      {directUrl ? <a className="cinema-button imdb-open" href={directUrl} target="_blank" rel="noopener noreferrer">
        <FiExternalLink aria-hidden="true" /> Open IMDb
      </a> : <a className="cinema-text-link" href={searchUrl} target="_blank" rel="noopener noreferrer">
        IMDb match unavailable · Search IMDb
      </a>}
      {row.titleId && <RatingEditor mediaId={row.titleId} title={row.title} kind={row.kind ?? 'movie'}
        rating={row.currentRating} ratingUpdatedAt={row.ratingUpdatedAt} viewingStatus={row.viewingStatus} />}
      {row.acknowledgementCurrent && row.acknowledgmentStatus === 'awaiting_verification'
        ? <button type="button" className="cinema-text-link" disabled={pending} onClick={onUndo}>Undo acknowledgement</button>
        : canAcknowledge && <button type="button" className="cinema-button primary" disabled={pending}
          onClick={onAcknowledge}>Updated manually</button>}
    </div>
  </article>;
}
