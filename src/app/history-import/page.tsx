import Link from 'next/link';
import { HistoryImportBatches, HistoryImportControls } from '@/components/cinema/history-import';
import { Empty, Hero, Metrics, Panel } from '@/components/cinema/ui';
import { activeProfile } from '@/lib/local-session';
import { historyImport } from '@/lib/cinema/personal';
import type { Params } from '@/lib/cinema/catalog';

export default async function HistoryImportPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [profile, params] = await Promise.all([activeProfile(), searchParams]);
  const data = await historyImport(profile, params);
  return <main className="cinema-page">
    <Hero title="History import" label="Ratings are not viewing records">
      <p>Review your imported IMDb ratings. Only titles you explicitly confirm become viewing history, and their viewing dates stay unknown.</p>
    </Hero>
    {!profile || !data ? <Empty><p><Link className="cinema-text-link" href="/profile">Sign in</Link> to reconcile your personal import.</p></Empty> :
      !data.hasImports ? <Empty><p>No personal ratings have been imported for this profile.</p></Empty> : <>
        <Panel title="Import status">
          <Metrics items={[
            ['Imported ratings', data.summary.total],
            ['Matched titles', data.summary.matched],
            ['Viewed · date unknown', data.summary.confirmed],
            ['Excluded', data.summary.excluded],
            ['Awaiting review', data.summary.reviewing],
          ]} />
          <p>Imported ratings and the dates you rated them are preserved. Confirmation adds a separate unknown-date viewing event; it never copies the rating date into viewing history.</p>
          <p>Current import choice: <strong>{data.decision === 'ratings_only' ? 'ratings only' :
            data.decision === 'confirmed_unknown_dates' ? 'bulk history confirmation' : 'review in progress'}</strong></p>
        </Panel>
        <form className="cinema-filters history-import-search" action="/history-import" method="get">
          <label>Find an imported title or IMDb ID
            <input className="cinema-input" name="q" defaultValue={data.query} placeholder="Search imported titles" />
          </label>
          <button className="cinema-button" type="submit">Search</button>
          {data.query && <Link className="cinema-button" href="/history-import">Clear</Link>}
        </form>
        <HistoryImportControls provider={data.provider} rows={data.rows} />
        {data.pageCount > 1 && <nav className="cinema-row history-import-pagination" aria-label="Imported title pages">
          {data.page > 1 && <Link className="cinema-button" href={`/history-import?${new URLSearchParams({
            ...(data.query ? { q: data.query } : {}), page: String(data.page - 1),
          })}`}>Previous page</Link>}
          <span className="cinema-meta">Page {data.page} of {data.pageCount}</span>
          {data.page < data.pageCount && <Link className="cinema-button" href={`/history-import?${new URLSearchParams({
            ...(data.query ? { q: data.query } : {}), page: String(data.page + 1),
          })}`}>Next page</Link>}
        </nav>}
        <Panel title="Undo a confirmation batch">
          <p>Undo removes only the unknown-date viewing events created by that batch. Ratings and rating dates remain untouched.</p>
          <HistoryImportBatches batches={data.batches} provider={data.provider} />
        </Panel>
      </>}
  </main>;
}
