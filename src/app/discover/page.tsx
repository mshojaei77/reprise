import Link from 'next/link';
import { Suspense } from 'react';
import { FiSearch, FiSliders } from 'react-icons/fi';
import { Filter } from '@/components/cinema/filters';
import { MediaCard, Pagination, Shelf, hrefWith } from '@/components/cinema/ui';
import { PeopleRail } from '@/components/cinema/people-rail';
import { activeProfile } from '@/lib/local-session';
import { browseTitles, catalogFacets, hiddenGems, pageNumber, param, titlesById, type Params } from '@/lib/cinema/catalog';
import { embedQuery, personalMatches } from '@/lib/cinema/discovery';
import { displayPeople, personalPeople } from '@/lib/cinema/people';
import { tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { storyThemeOptions } from '@/lib/cinema/story-themes';
import { scoreTasteCandidate } from '@/lib/cinema/taste-model';
import { traktRelatedPicks } from '@/lib/cinema/trakt-discovery';

export default async function Discover({ searchParams }: { searchParams: Promise<Params> }) {
  const [params, profile] = await Promise.all([searchParams, activeProfile()]);
  const query = param(params, 'q', 200);
  const filtered = Boolean(query || ['kind', 'genre', 'year', 'runtime', 'story', 'theme', 'mood', 'language', 'director', 'actor', 'sort', 'page', 'browse']
    .some(key => param(params, key)));
  return <main className="cinema-page">
    <header className="page-heading"><span className="eyebrow">Beyond the obvious</span><h1>Discover</h1>
      <p>Follow an idea, a filmmaker, or a story you can’t stop thinking about.</p></header>
    <form action="/discover" className="cinema-form discover-search" role="search">
      <div className="cinema-row">
        <label className="search-field"><span className="sr-only">Search movies and series</span>
          <input name="q" maxLength={200} defaultValue={query} placeholder="Try “a mystery on a remote island”" /></label>
        <Filter label="Search mode" name="mode" value={param(params, 'mode') || (query ? '' : 'semantic')}
          any="Keywords" options={[['semantic', 'Story search']]} />
        <button className="cinema-button primary"><FiSearch /> Search</button>
      </div>
      <details><summary className="cinema-button"><FiSliders /> Filters</summary>
        <Suspense fallback={<p>Loading filters…</p>}><DiscoverFilters params={params} /></Suspense>
      </details>
    </form>
    <nav className="cinema-row" aria-label="Explore the catalog">
      {([['movie', 'Movies'], ['series', 'TV Series'], ['anime', 'Anime']] as const).map(([kind, label]) =>
        <Link key={kind} className="cinema-button" href={hrefWith('/discover', params, { kind, page: '' })}
          aria-current={param(params, 'kind') === kind ? 'page' : undefined}>{label}</Link>)}
      <Link className="cinema-text-link" href="/discover?browse=1">Browse all</Link>
      {filtered && <Link className="cinema-text-link" href="/discover">Clear filters</Link>}
    </nav>
    {filtered && <nav className="active-filter-chips" aria-label="Active filters">
      {(['kind', 'story', 'genre', 'theme', 'mood', 'language', 'director', 'actor', 'year', 'runtime', 'sort'] as const)
        .filter(key => param(params, key))
        .map(key => {
          const value = param(params, key);
          const storyLabel = key === 'story' ? storyThemeOptions().find(([id]) => id === value)?.[1] : undefined;
          const label = storyLabel ?? (key === 'kind' ? ({ movie: 'Movies', series: 'TV Series' } as Record<string, string>)[value] : value);
          return <Link key={key} className="active-filter-chip"
            href={hrefWith('/discover', params, { [key]: '', page: '' })}
            aria-label={`Remove ${key} filter ${label}`}>{label} <span aria-hidden="true">×</span></Link>;
        })}
    </nav>}
    <Suspense key={JSON.stringify(params)} fallback={<div className="cinema-skeleton hero-skeleton" role="status" aria-label="Loading titles" />}>
      {filtered ? <Results params={params} query={query} /> : <Explore profile={profile} />}
    </Suspense>
  </main>;
}

async function DiscoverFilters({ params }: { params: Params }) {
  const facets = await catalogFacets();
  return <div className="cinema-filters">
    <Filter label="Story" name="story" value={param(params, 'story')} options={storyThemeOptions()} />
    <Filter label="Type" name="kind" value={param(params, 'kind')} options={[[ 'movie', 'Movies' ], [ 'series', 'TV Series' ], ['anime', 'Anime']]} />
    <Filter label="Genre" name="genre" value={param(params, 'genre')} options={facets.genres} />
    <Filter label="Origin language" name="language" value={param(params, 'language')} options={facets.languages} />
    <Filter label="Theme" name="theme" value={param(params, 'theme')} options={facets.themes} />
    <label>Release year<input type="number" min={1880} max={9999} name="year" defaultValue={param(params, 'year')} /></label>
    <Filter label="Runtime" name="runtime" value={param(params, 'runtime')} options={[[ 'short', '100 min or less' ], [ 'long', 'Over 100 min' ]]} />
    <Filter label="Sort" name="sort" value={param(params, 'sort')} any="Best match / title" options={[[ 'recent', 'Newest release' ]]} />
    {param(params, 'director') && <input type="hidden" name="director" value={param(params, 'director')} />}
    {param(params, 'actor') && <input type="hidden" name="actor" value={param(params, 'actor')} />}
  </div>;
}

async function Results({ params, query }: { params: Params; query: string }) {
  const semantic = Boolean(query && param(params, 'mode') === 'semantic');
  const vector = semantic ? await embedQuery(query) : null;
  const rows = await browseTitles(params, query, vector);
  return <section><div className="section-head"><h2>{query ? 'Search results' : 'Browse the catalog'}</h2></div>
    {semantic && !vector && <p role="status">Story search is unavailable. Showing keyword matches.</p>}
    {rows.length ? <div className="cinema-grid">{rows.slice(0, 24).map(({ title }) =>
      <MediaCard key={title.id} title={title} showFeedback={false} />)}</div> : <p>No titles match. Try another search.</p>}
    <Pagination path="/discover" params={params} page={pageNumber(params)} more={rows.length > 24} />
  </section>;
}

async function Explore({ profile }: { profile?: string }) {
  const [matches, gems, snapshot, people, trakt] = await Promise.all([
    personalMatches(profile), hiddenGems(profile), profile ? tasteSnapshot(profile) : null,
    profile ? personalPeople(profile) : null,
    traktRelatedPicks(profile),
  ]);
  const used = new Set(matches.slice(0, 10).map(item => item.id));
  const titles = await titlesById(matches.slice(10).map(item => item.id));
  const picks = matches.slice(10).flatMap(item => {
    const title = titles.get(item.id);
    return title ? [{ title, description: item.short_reason, reason: item.explanation }] : [];
  });
  const familiar = new Set(snapshot?.history.filter(item => (item.state.rating ?? 0) >= 8)
    .map(item => item.language).filter(Boolean));
  const novelty = [...picks].sort((a, b) => Number(Boolean(b.title.language && !familiar.has(b.title.language))) -
    Number(Boolean(a.title.language && !familiar.has(a.title.language)))).slice(0, 6);
  novelty.forEach(item => used.add(item.title.id));
  const more = picks.filter(item => !used.has(item.title.id)).slice(0, 6);
  more.forEach(item => used.add(item.title.id));
  const directors = displayPeople(people?.directors ?? []);
  const actors = displayPeople(people?.actors ?? []);
  return <>
    <Shelf title="New perspectives" items={novelty} />
    <Shelf title="More to explore" items={more} />
    {trakt.length > 0 && <section>
      <Shelf title="Related on Trakt" caption="Community related titles matched to your local catalog." items={trakt} />
      <p className="cinema-meta">Related-title discovery from <a href="https://trakt.tv" rel="noreferrer">Trakt</a>. Your ratings stay in Reprise.</p>
    </section>}
    <Shelf title="Hidden gems" items={gems.filter(title => !used.has(title.id) && (!snapshot ||
      !scoreTasteCandidate(snapshot.taste, { ...title, mediaId: title.id }, snapshot.preferences).excluded))
      .map(title => ({ title, showFeedback: Boolean(profile) }))} />
    <PeopleRail title={directors.label} role="director" people={directors.items} />
    <PeopleRail title={actors.label} role="actor" people={actors.items} />
  </>;
}
