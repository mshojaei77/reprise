import Link from 'next/link';
import { ActionForm } from '@/components/cinema/forms';
import { Panel } from '@/components/cinema/ui';
import {
  changeCollection, createSmartWatchlist, refreshSmartWatchlistNow, setGeneratedCollectionArchived,
  setGeneratedCollectionPinned, setSmartWatchlistFrozen,
} from '@/lib/cinema/actions';
import { smartWatchlistsForProfile } from '@/lib/cinema/smart-watchlists';

export async function SmartWatchlistsPanel({ profile }: { profile: string }) {
  const allLists = await smartWatchlistsForProfile(profile, true);
  const lists = allLists.filter(list => !list.archived);
  const archived = allLists.filter(list => list.archived);
  return <section className="cinema-stack" aria-label="Smart Watchlists">
    <Panel title="Smart Watchlists">
      <p>Save a natural-language request as a live recommendation specification. Results come from your local catalog and production taste ranking.</p>
      <details>
        <summary className="cinema-button">Create a Smart Watchlist</summary>
        <ActionForm action={createSmartWatchlist} label="Create Smart Watchlist">
          <label>Name<input name="name" required maxLength={100} placeholder="Historical epics for the weekend" /></label>
          <label>What should Watchify find?<textarea name="prompt" required minLength={5} maxLength={400} rows={3}
            placeholder="Adventure movies with revenge, under 150 minutes, before 2010" /></label>
          <label>Refresh<select name="refreshPolicy" defaultValue="weekly">
            <option value="manual">Manual</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
          </select></label>
        </ActionForm>
      </details>
    </Panel>
    {lists.map(list => <section className="cinema-panel smart-watchlist-row" key={list.id}>
      <div className="section-head"><h3>{list.name}</h3>
        <span className="cinema-meta">{list.items.length} current matches</span></div>
      <p>{list.smartPrompt}</p>
      <p className="cinema-meta">{list.frozen ? 'Frozen' : `${list.refreshPolicy} refresh`} ·
        {list.lastRefreshedAt ? ` Updated ${list.lastRefreshedAt.toISOString().slice(0, 10)}` : ' Not refreshed yet'}</p>
      <div className="cinema-row">
        <Link className="cinema-button" href={`/library/collections/${list.id}`} prefetch={false}>Open Smart Watchlist</Link>
        <ActionForm action={refreshSmartWatchlistNow} label="Refresh now" inline>
          <input type="hidden" name="id" value={list.id} />
        </ActionForm>
        <ActionForm action={setSmartWatchlistFrozen} label={list.frozen ? 'Resume refresh' : 'Freeze list'} inline>
          <input type="hidden" name="id" value={list.id} />
          <input type="hidden" name="frozen" value={String(!list.frozen)} />
        </ActionForm>
        <ActionForm action={setGeneratedCollectionPinned} label={list.pinned ? 'Unpin' : 'Pin below navigation'} inline>
          <input type="hidden" name="id" value={list.id} /><input type="hidden" name="pinned" value={String(!list.pinned)} />
        </ActionForm>
        <ActionForm action={setGeneratedCollectionArchived} label="Archive" confirm={`Archive “${list.name}”? You can restore it later from your collections.`} inline>
          <input type="hidden" name="id" value={list.id} /><input type="hidden" name="archived" value="true" />
        </ActionForm>
        <ActionForm action={changeCollection} label="Delete" confirm={`Delete “${list.name}”? Your ratings and title history will stay unchanged.`} inline>
          <input type="hidden" name="id" value={list.id} />
          <input type="hidden" name="operation" value="delete" />
        </ActionForm>
      </div>
      {!list.items.length && <p className="cinema-meta">No current recommendations match. Edit the request or refresh after adding more taste evidence.</p>}
    </section>)}
    {!lists.length && <p className="cinema-meta">No Smart Watchlists saved yet.</p>}
    {archived.length > 0 && <details className="cinema-panel"><summary>Archived Smart Watchlists ({archived.length})</summary>
      <div className="cinema-stack">{archived.map(list => <div className="cinema-row" key={list.id}>
        <Link className="cinema-text-link" href={`/library/collections/${list.id}`}>{list.name}</Link>
        <ActionForm action={setGeneratedCollectionArchived} label="Restore" inline>
          <input type="hidden" name="id" value={list.id} /><input type="hidden" name="archived" value="false" />
        </ActionForm>
      </div>)}</div>
    </details>}
  </section>;
}
