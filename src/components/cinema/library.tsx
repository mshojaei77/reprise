import Link from 'next/link';
import { Filter } from './filters';
import { ActionForm } from './forms';
import { FiGrid, FiList, FiSliders } from 'react-icons/fi';
import { Empty, MediaCard, Pagination, Panel, hrefWith } from './ui';
import { catalogFacets, pageNumber, param, titlesById, type Params } from '@/lib/cinema/catalog';
import { changeCollection } from '@/lib/cinema/actions';
import { collectionList, library, libraryTabs, type LibraryTab } from '@/lib/cinema/personal';
import { activeProfile } from '@/lib/local-session';
import { SafeImage } from '@/components/cinema/safe-image';
import { artworkFallbackSources } from '@/lib/providers/resolve-field';

export async function Library({ params, queue = false }: { params: Params; queue?: boolean }) {
  const profile = await activeProfile();
  const path = queue ? '/watchlist' : '/library';
  const requested = param(params, 'tab');
  const tab = queue ? 'watchlist' : Object.hasOwn(libraryTabs, requested) ? requested as LibraryTab : 'all';
  const [results, lists, facets] = await Promise.all([library(profile, tab, params), collectionList(profile), catalogFacets()]);
  const { rows, counts } = results;
  const collectionTitles = await titlesById(lists.flatMap(list => list.cover ? [list.cover] : []));
  return <main className="cinema-page">
    <div className="cinema-stack">
      <header className="page-heading"><h1>{queue ? 'Watchlist' : 'Library'}</h1>
        {counts && <p>{queue ? `${counts.watchlist} saved for later` : `${counts.rated} rated · ${counts.average ?? '—'}/10 average · ${counts.high} rated 8 or higher`}</p>}
      </header>
      {!profile ? <Empty><Link className="cinema-text-link" href="/profile">Sign in to open your {queue ? 'watchlist' : 'library'}</Link></Empty> : <>
        {!queue && <nav aria-label="Library sections" className="cinema-tabs">{Object.entries(libraryTabs).map(([key, label]) =>
          <Link key={key} aria-current={tab === key ? 'page' : undefined}
            href={hrefWith(path, params, { tab: key, page: '' })}>{label} {counts?.[key as LibraryTab]}</Link>)}</nav>}
        <form className="cinema-form library-toolbar" action={path}>
          <input type="hidden" name="tab" value={tab} />
          <input type="hidden" name="view" value={param(params, 'view')} />
          <div className="cinema-row">
            <label className="search-field">Search your titles<input name="q" maxLength={100} defaultValue={param(params, 'q')} /></label>
            <Filter label="Sort" name="sort" value={param(params, 'sort')} any="Recently rated" options={[
              ['rating', 'Highest rated'], ['low', 'Lowest rated'], ['watched', 'Recently watched'],
              ['released', 'Release date'], ['title', 'Alphabetical'], ['added', 'Recently added'],
            ]} />
            <Link className="cinema-icon-button" aria-label="Grid view" title="Grid view" href={hrefWith(path, params, { view: '' })}><FiGrid /></Link>
            <Link className="cinema-icon-button" aria-label="List view" title="List view" href={hrefWith(path, params, { view: 'list' })}><FiList /></Link>
            <button className="cinema-button primary">Apply</button>
          </div>
          <details><summary className="cinema-button"><FiSliders /> Filters</summary><div className="cinema-filters">
            <Filter label="Type" name="kind" value={param(params, 'kind')} options={[[ 'movie', 'Movies' ], [ 'series', 'TV series' ]]} />
            {facets.genres.length > 0 && <Filter label="Genre" name="genre" value={param(params, 'genre')} options={facets.genres} />}
            <label>Year added<input type="number" min={1900} max={9999} name="added" defaultValue={param(params, 'added')} /></label>
            <label>Minimum rating<input type="number" min={1} max={10} name="rating" defaultValue={param(params, 'rating')} /></label>
            <Link className="cinema-text-link" href={hrefWith(path, {}, { tab })}>Reset filters</Link>
          </div></details>
        </form>
        {rows.length ? <div className={param(params, 'view') === 'list' ? 'cinema-list' : 'cinema-grid'}>
          {rows.slice(0, 24).map(({ title, state }) => <MediaCard key={title.id} title={title} state={state}
            context={queue ? 'watchlist' : 'library'} />)}</div> : <Empty><p>{queue ? 'Save a title to keep it here.' : 'No titles match these filters.'}</p>
          <Link className="cinema-text-link" href="/discover">Discover titles</Link></Empty>}
        <Pagination path={path} params={params} page={pageNumber(params)} more={rows.length > 24} />
      </>}
    </div>
    {profile && !queue && <aside className="cinema-stack">
      <Panel title="My collections">
        {lists.length ? <div className="cinema-stack">{lists.map(list => {
          const cover = list.cover ? collectionTitles.get(list.cover) : null;
          const image = cover && (cover.backdropUrl ?? cover.posterUrl);
          return <Link className="cinema-card" href={`/library/collections/${list.id}`} key={list.id}>
            {image ? <SafeImage alt="" src={image} mediaId={cover?.id} assetType={cover?.backdropUrl ? 'backdrop' : 'poster'} queuePriority={3}
              fallbackSources={cover?.backdropUrl ? artworkFallbackSources('backdrop', [
                { provider: 'fanart', source: cover.fanartBackdropUrl },
              ]) : artworkFallbackSources('poster', [
                { provider: 'omdb', source: cover?.omdbPosterUrl },
                { provider: 'fanart', source: cover?.fanartPosterUrl },
              ])}
              fallbackSrc={cover?.backdropUrl ? '/images/backdrop-fallback.svg' : undefined} fill unoptimized sizes="300px" />
              : <span aria-hidden="true" className="placeholder-still" />}
            <h3>{list.name}</h3><span className="cinema-meta">{list.count} titles</span>
          </Link>;
        })}</div> : <p>Give a group of films a home of its own.</p>}
        <details><summary>New collection</summary><ActionForm action={changeCollection} label="Create collection">
          <input type="hidden" name="operation" value="create" /><label>Name<input name="name" required maxLength={100} /></label>
        </ActionForm></details>
      </Panel>
      <div className="cinema-row"><Link className="cinema-text-link" href="/settings#data">Import and export</Link>
        <Link className="cinema-text-link" href="/quick-add?mode=history">Review imported history</Link></div>
    </aside>}
  </main>;
}
