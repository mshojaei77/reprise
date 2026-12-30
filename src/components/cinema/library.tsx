import Link from 'next/link';
import { Suspense } from 'react';
import { Filter } from './filters';
import { ActionForm } from './forms';
import { FiGrid, FiList, FiSliders } from 'react-icons/fi';
import { Empty, MediaCard, Pagination, Panel, Shelf, hrefWith } from './ui';
import { catalogFacets, pageNumber, param, type Params } from '@/lib/cinema/catalog';
import { changeCollection, createCollectionFolder, deleteCollectionFolder } from '@/lib/cinema/actions';
import { collectionFolderList, collectionList, library, libraryTabs, personalTopTenCandidates,
  personalTopTenForProfile, upNextSeries, type LibraryTab } from '@/lib/cinema/personal';
import { activeProfile } from '@/lib/local-session';
import { smartWatchlist } from '@/lib/cinema/smart-watchlist-order';
import { SmartWatchlistsPanel } from '@/components/cinema/smart-watchlists';
import { LibrarySelectionProvider, SelectableMedia } from './library-selection';
import { ImdbSyncCenter } from './imdb-sync-center';
import { imdbSyncPendingCount } from '@/lib/cinema/rating-sync';
import { PersonalTopTenEditor } from '@/components/cinema/personal-top-ten-editor';
import { WatchlistEnhancements } from '@/components/cinema/watchlist-enhancements';

export function Library({ params, queue = false }: { params: Params | Promise<Params>; queue?: boolean }) {
  return <Suspense fallback={<LibraryPending queue={queue} />}>
    <LibraryContent params={params} queue={queue} />
  </Suspense>;
}

async function PersonalTopTenContent({ profile }: { profile: string }) {
  const [candidates, initial] = await Promise.all([
    personalTopTenCandidates(profile), personalTopTenForProfile(profile),
  ]);
  return <main className="cinema-page personal-top-ten-page">
    <header className="page-heading"><h1>Your Top 10</h1><p>Choose and reorder the titles that best define your cinema.</p>
      <Link className="cinema-text-link" href="/library">Back to Library</Link></header>
    <PersonalTopTenEditor candidates={candidates} initial={initial} />
  </main>;
}

async function LibraryContent({ params: routeParams, queue }: { params: Params | Promise<Params>; queue: boolean }) {
  const [params, profile] = await Promise.all([routeParams, activeProfile()]);
  if (!queue && profile && param(params, 'view') === 'top10') {
    return <Suspense fallback={<main className="cinema-page personal-top-ten-page"><header className="page-heading">
      <h1>Your Top 10</h1><p>Choose and reorder the titles that best define your cinema.</p>
    </header><div className="cinema-skeleton hero-skeleton" aria-hidden="true" /></main>}>
      <PersonalTopTenContent profile={profile} />
    </Suspense>;
  }
  const path = queue ? '/watchlist' : '/library';
  const showUpNext = queue && param(params, 'kind') === 'series';
  const requested = param(params, 'tab');
  const tab = queue ? 'watchlist' : Object.hasOwn(libraryTabs, requested) ? requested as LibraryTab : 'all';
  const requestedSort = param(params, 'sort') || (queue ? 'smart' : '');
  const [results, collections, folders, upNext] = await Promise.all([
    queue && requestedSort === 'smart' && profile ? smartWatchlist(profile, params) : library(profile, tab, params),
    profile && !queue ? collectionList(profile) : Promise.resolve([]),
    profile && !queue ? collectionFolderList(profile) : Promise.resolve([]),
    showUpNext && profile ? upNextSeries(profile, 6) : Promise.resolve([]),
  ]);
  const syncView = !queue && param(params, 'view') === 'imdb-sync';
  const { rows, counts } = results;
  const visibleRows = rows;
  const page = pageNumber(params);
  const start = requestedSort === 'smart' ? (page - 1) * 24 : 0;
  const pageRows = visibleRows.slice(start, start + 24);
  const moreRows = requestedSort === 'smart' ? visibleRows.length > start + 24 : rows.length > 24;
  return <main className={queue ? "cinema-page queue-screen" : "cinema-page library-screen"}>
    <div className="cinema-stack">
      <header className="page-heading"><h1>{queue ? 'My Watchlist' : 'Library'}</h1>
         {counts && <p>{queue ? `${counts.watchlist} saved for later` : `${counts.rated} rated · ${counts.average ?? '—'}/10 average · ${counts.high} high-rated`}</p>}
         {queue && <Link className="cinema-text-link" href={hrefWith('/watchlist', params, { enhance: param(params, 'enhance') === '1' ? '' : '1', page: '' })}>
           {param(params, 'enhance') === '1' ? 'Close suggestions' : 'Enhance your Watchlist'}
         </Link>}
      </header>
      {!profile ? <Empty><Link className="cinema-text-link" href="/profile">Sign in to open your {queue ? 'watchlist' : 'library'}</Link></Empty> : <>
         {syncView ? <><div className="cinema-row"><Link className="cinema-text-link" href="/library">Back to Library</Link></div>
           <ImdbSyncCenter profile={profile} /></> : <>
         <form className="cinema-form library-toolbar" action={path}>
          <input type="hidden" name="view" value={param(params, 'view')} />
          <div className="cinema-row">
            <label className="search-field"><span className="sr-only">Search your titles</span><input placeholder={queue ? "Search your watchlist…" : "Search your library…"} name="q" maxLength={100} defaultValue={param(params, 'q')} /></label>
            {!queue && <Filter label="Show" name="tab" value={tab} options={Object.entries(libraryTabs).map(([key, label]) =>
              [key, `${label} ${counts?.[key as LibraryTab] ?? 0}`] as [string, string])} />}
            <Filter label={queue ? 'Smart order' : 'Sort'} name="sort" value={requestedSort} any="Recently rated" options={[
              ['rating', 'Highest rated'], ['low', 'Lowest rated'], ['watched', 'Recently watched'],
              ['released', 'Release date'], ['title', 'Alphabetical'], ['added', 'Recently added'],
              ...(queue ? [['smart', 'Smart Order'] as [string, string]] : []),
            ]} />
            <Link className="cinema-icon-button" aria-label="Grid view" title="Grid view" href={hrefWith(path, params, { view: '' })}><FiGrid /></Link>
            <Link className="cinema-icon-button" aria-label="List view" title="List view" href={hrefWith(path, params, { view: 'list' })}><FiList /></Link>
            <button className="cinema-button primary">Apply</button>
          </div>
          <nav className="format-links" aria-label="Media format">
            {([['', 'All'], ['movie', 'Movies'], ['series', 'TV shows'], ['anime', 'Anime']] as const).map(([kind,label]) =>
              <Link key={label} href={hrefWith(path,params,{kind,page:''})} aria-current={param(params,'kind') === kind ? 'page' : undefined}>{label}</Link>)}
          </nav>
          {!queue && <Link className="cinema-text-link imdb-sync-shortcut" href={hrefWith('/library', params, { view: 'imdb-sync', tab: '', page: '' })}>
            IMDb Sync <Suspense fallback={null}><ImdbSyncBadge profile={profile!} /></Suspense>
          </Link>}
          <details open={Boolean(param(params, 'genre') || param(params, 'added') || param(params, 'rating'))}><summary className="cinema-button"><FiSliders /> Filters</summary><div className="cinema-filters">
            <input type="hidden" name="kind" value={param(params, 'kind')} />
            {!queue && <Suspense fallback={null}><LibraryFacetFilters params={params} collections={collections} /></Suspense>}
            <label>Year added<input type="number" min={1900} max={9999} name="added" defaultValue={param(params, 'added')} /></label>
            <label>Minimum rating<input type="number" min={1} max={10} step="0.1" name="rating" defaultValue={param(params, 'rating')} /></label>
            <Link className="cinema-text-link" href={hrefWith(path, {}, { tab })}>Reset filters</Link>
          </div></details>
        </form>
         {upNext.length > 0 && <Shelf title="Up Next" caption="Series you chose to keep watching."
           items={upNext.map(({ title, state }) => ({ title, state, context: 'watchlist' as const }))} />}
         {pageRows.length ? <LibrarySelectionProvider mediaIds={pageRows.map(row => row.title.id)}
           ratingsById={Object.fromEntries(pageRows.map(row => [row.title.id, row.state.rating]))}
           collections={collections.filter(collection => collection.collectionType === 'manual').map(({ id, name }) => ({ id, name }))}>
          <div className={param(params, 'view') === 'list' ? 'cinema-list' : 'cinema-grid'}>
            {pageRows.map(({ title, state }) => <SelectableMedia key={title.id} mediaId={title.id} title={title.title}>
              <MediaCard title={title} state={state} context={queue ? 'watchlist' : 'library'} />
            </SelectableMedia>)}
          </div>
         </LibrarySelectionProvider> : upNext.length ? null : <Empty><p>{queue ? 'Save a title to keep it here.' : 'No titles match these filters.'}</p>
           <Link className="cinema-text-link" href="/discover">Discover titles</Link></Empty>}
         <Pagination path={path} params={params} page={page} more={moreRows} />
         {queue && param(params, 'enhance') === '1' && <WatchlistEnhancements profile={profile} />}
         </>}
       </>}
    </div>
    {profile && !queue && <aside className="cinema-stack">
      <Panel title="Create a collection">
        <p>Save a group of titles. Your collections stay linked below the navigation.</p>
        <details id="new-collection" open={param(params, 'create') === '1'}><summary>New collection</summary><ActionForm action={changeCollection} label="Create collection">
          <input type="hidden" name="operation" value="create" /><label>Name<input name="name" required maxLength={100} /></label>
          <label>Folder<select name="folderId" defaultValue=""><option value="">No folder</option>
            {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></label>
        </ActionForm></details>
        <details><summary>New folder</summary><ActionForm action={createCollectionFolder} label="Create folder">
          <label>Folder name<input name="name" required maxLength={80} /></label>
        </ActionForm></details>
        {folders.length > 0 && <details><summary>Manage folders ({folders.length})</summary>
          {folders.map(folder => <div className="collection-folder-manage-row" key={folder.id}>
            <strong>{folder.name}</strong>
            <ActionForm action={deleteCollectionFolder} label="Remove folder" confirm={`Remove “${folder.name}”? Collections in it will remain in your library.`} inline>
              <input type="hidden" name="id" value={folder.id} />
            </ActionForm>
          </div>)}
        </details>}
      </Panel>
      <div className="cinema-row"><Link className="cinema-text-link" href="/settings#data">Import and export</Link>
        <Link className="cinema-text-link" href="/quick-add?mode=history">Review imported history</Link></div>
    </aside>}
    {profile && queue && <SmartWatchlistsPanel profile={profile} />}
  </main>;
}

function LibraryPending({ queue }: { queue: boolean }) {
  return <main className={queue ? 'cinema-page queue-screen' : 'cinema-page library-screen'}>
    <div className="cinema-stack">
      <header className="page-heading"><h1>{queue ? 'My Watchlist' : 'Library'}</h1></header>
      <div className="cinema-grid" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => <div key={index} className="cinema-skeleton poster-skeleton" />)}
      </div>
    </div>
  </main>;
}

async function ImdbSyncBadge({ profile }: { profile: string }) {
  const count = await imdbSyncPendingCount(profile);
  return count > 0 ? `· ${count} to review` : null;
}

async function LibraryFacetFilters({ params, collections }: { params: Params; collections: Awaited<ReturnType<typeof collectionList>> }) {
  const facets = await catalogFacets();
  return <>
    {facets.genres.length > 0 && <Filter label="Genre" name="genre" value={param(params, 'genre')} options={facets.genres} />}
    {collections.some(collection => collection.collectionType === 'manual') && <Filter label="Collection" name="collection"
      value={param(params, 'collection')} options={collections.filter(collection => collection.collectionType === 'manual')
        .map(collection => [collection.id, collection.name])} />}
  </>;
}
