import Link from 'next/link';
import { Suspense } from 'react';
import { FiSearch, FiSliders } from 'react-icons/fi';
import { Filter } from '@/components/cinema/filters';
import { MediaCard, Pagination, Shelf, hrefWith } from '@/components/cinema/ui';
import { PeopleRail } from '@/components/cinema/people-rail';
import { activeProfile } from '@/lib/local-session';
import { browseTitles, catalogFacets, hiddenGems, pageNumber, param, titlesById, type Params, type Title } from '@/lib/cinema/catalog';
import { embedQuery, personalMatches } from '@/lib/cinema/discovery';
import { displayPeople, personalPeople } from '@/lib/cinema/people';
import { tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { storyThemeOptions } from '@/lib/cinema/story-themes';
import { scoreTasteCandidate } from '@/lib/cinema/taste-model';
import { traktRelatedPicks } from '@/lib/cinema/trakt-discovery';
import { MixCovers } from '@/components/cinema/mix-covers';
import { ActionForm } from '@/components/cinema/forms';
import { refreshWeeklyDiscoveries, setCreatorFollow } from '@/lib/cinema/actions';
import { followedCreators } from '@/lib/cinema/creators';
import { AskWatchify } from '@/components/cinema/ask-watchify';
import { matchesRadioSeed, radioSeedTypes, validRadioSeedType } from '@/lib/cinema/radio-seeds';
import { weeklyDiscoveries } from '@/lib/cinema/weekly-discoveries';
import { filterSessionCandidates } from '@/lib/cinema/session-intent';

export default async function Discover({ searchParams }: { searchParams: Promise<Params> }) {
  const [params, profile] = await Promise.all([searchParams, activeProfile()]);
  const query = param(params, 'q', 200);
  const view = param(params, 'view');
  const filtered = Boolean(query || ['kind', 'genre', 'year', 'runtime', 'story', 'theme', 'mood', 'language', 'director', 'actor', 'writer', 'studio', 'collection', 'sort', 'page', 'browse']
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
    <details className="cinema-panel ask-watchify-panel">
      <summary>Ask Watchify</summary>
      <AskWatchify />
    </details>
    <nav className="cinema-row" aria-label="Explore the catalog">
      {([['movie', 'Movies'], ['series', 'TV Series'], ['anime', 'Anime']] as const).map(([kind, label]) =>
        <Link key={kind} className="cinema-button" prefetch={false}
          href={hrefWith('/discover', params, { kind, page: '' })}
          aria-current={param(params, 'kind') === kind ? 'page' : undefined}>{label}</Link>)}
      <Link className="cinema-text-link" href="/discover?browse=1" prefetch={false}>Browse all</Link>
      {filtered && <Link className="cinema-text-link" href="/discover" prefetch={false}>Clear filters</Link>}
    </nav>
    <nav className="cinema-row" aria-label="Personal discovery">
      {!view ? <>
        <Link className="cinema-text-link" href="/discover?view=mixes">Cinema Mixes</Link>
        <Link className="cinema-text-link" href="/discover?view=weekly">Weekly Discoveries</Link>
        <Link className="cinema-text-link" href="/discover?view=premieres">Premiere Radar</Link>
        <Link className="cinema-text-link" href="/discover?view=creators">Creators</Link>
      </> : <Link className="cinema-text-link" href="/discover">All discovery</Link>}
    </nav>
    {filtered && <nav className="active-filter-chips" aria-label="Active filters">
    {(['kind', 'story', 'genre', 'theme', 'mood', 'language', 'director', 'actor', 'writer', 'studio', 'collection', 'year', 'runtime', 'sort'] as const)
        .filter(key => param(params, key))
        .map(key => {
          const value = param(params, key);
          const storyLabel = key === 'story' ? storyThemeOptions().find(([id]) => id === value)?.[1] : undefined;
          const label = storyLabel ?? (key === 'kind' ? ({ movie: 'Movies', series: 'TV Series' } as Record<string, string>)[value] : value);
          return <Link key={key} className="active-filter-chip" prefetch={false}
            href={hrefWith('/discover', params, { [key]: '', page: '' })}
            aria-label={`Remove ${key} filter ${label}`}>{label} <span aria-hidden="true">×</span></Link>;
        })}
    </nav>}
    <Suspense key={JSON.stringify(params)} fallback={<div className="cinema-skeleton hero-skeleton" role="status" aria-label="Loading titles" />}>
      {filtered ? <Results params={params} query={query} profile={profile} /> : <Explore profile={profile} view={view}
        seed={param(params, 'seed', 120)} seedType={param(params, 'seedType', 20)}
        exploration={param(params, 'explore') === 'more' ? 'more' : 'familiar'}
        archived={param(params, 'archived') === '1'} />}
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
    {param(params, 'writer') && <input type="hidden" name="writer" value={param(params, 'writer')} />}
    {param(params, 'studio') && <input type="hidden" name="studio" value={param(params, 'studio')} />}
    {param(params, 'collection') && <input type="hidden" name="collection" value={param(params, 'collection')} />}
  </div>;
}

async function Results({ params, query, profile }: { params: Params; query: string; profile?: string }) {
  const semantic = Boolean(query && param(params, 'mode') === 'semantic');
  const vector = semantic ? await embedQuery(query) : null;
  const rows = await browseTitles(params, query, vector);
  return <section><div className="section-head"><h2>{query ? 'Search results' : 'Browse the catalog'}</h2></div>
    {semantic && !vector && <p role="status">Story search is unavailable. Showing keyword matches.</p>}
    {rows.length ? <div className="cinema-grid">{rows.slice(0, 24).map(({ title }, position) =>
      <MediaCard key={title.id} title={title} showFeedback={Boolean(profile)} context="discovery"
        exposureSurface={query ? 'search' : 'browse'} recommendationSource={semantic ? 'semantic_search' : 'catalog'} position={position} />)}</div> : <p>No titles match. Try another search.</p>}
    <Pagination path="/discover" params={params} page={pageNumber(params)} more={rows.length > 24} />
  </section>;
}

async function Explore({ profile, view, seed, seedType, exploration, archived }: {
  profile?: string; view: string; seed: string; seedType: string; exploration: 'familiar' | 'more'; archived: boolean;
}) {
  if (view === 'mixes') return <MixCovers profile={profile ?? ''} limit={12} includeArchived={archived} />;
  if (view === 'weekly') return <RecommendationView profile={profile} title="Weekly Discoveries" weekly exploration={exploration} />;
  if (view === 'premieres') return <PremiereRadar profile={profile} />;
  if (view === 'creators') return <CreatorDiscovery profile={profile} />;
  if (view === 'radio') return <CinemaRadio profile={profile} seed={seed} seedType={seedType} />;
  const [matches, gems, snapshot, people, trakt] = await Promise.all([
    personalMatches(profile), hiddenGems(profile), profile ? tasteSnapshot(profile) : null,
    profile ? personalPeople(profile) : null,
    traktRelatedPicks(profile),
  ]);
  const used = new Set(matches.slice(0, 10).map(item => item.id));
  const titles = await titlesById(matches.slice(10).map(item => item.id));
  const picks = matches.slice(10).flatMap(item => {
    const title = titles.get(item.id);
    return title ? [{ title, description: item.short_reason, reason: item.explanation,
      recommendationSource: item.retrieval_sources.join(',') }] : [];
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
      <Shelf title="Related on Trakt" caption="Community related titles matched to your local catalog."
        items={trakt.map(item => ({ ...item, recommendationSource: 'trakt' }))} />
      <p className="cinema-meta">Related-title discovery from <a href="https://trakt.tv" rel="noreferrer">Trakt</a>. Your ratings stay in Watchify.</p>
    </section>}
    <Shelf title="Hidden gems" items={gems.filter(title => !used.has(title.id) && (!snapshot ||
      !scoreTasteCandidate(snapshot.taste, { ...title, mediaId: title.id }, snapshot.preferences).excluded))
      .map(title => ({ title, showFeedback: Boolean(profile), recommendationSource: 'hidden_gems' }))} />
    <PeopleRail title={directors.label} role="director" people={directors.items} />
    <PeopleRail title={actors.label} role="actor" people={actors.items} />
  </>;
}

async function RecommendationView({ profile, title, weekly = false, exploration = 'familiar' }: {
  profile?: string; title: string; weekly?: boolean; exploration?: 'familiar' | 'more';
}) {
  if (!profile) return <p>Sign in to see recommendations shaped by your cinema.</p>;
  let items: Array<{ title: Title; description?: string; reason?: string; recommendationSource?: string }> = [];
  if (weekly) {
    const matches = await weeklyDiscoveries(profile);
    const candidates = exploration === 'more' ? filterSessionCandidates(matches, {
      kind: '', mood: '', minutes: null, exploration,
    }) : matches;
    items = candidates.map(match => ({ title: match.title, description: match.description,
      reason: match.reason, recommendationSource: match.retrieval_sources.join(',') }));
  } else {
    const matches = await personalMatches(profile, 18);
    const titles = await titlesById(matches.map(match => match.id));
    items = matches.flatMap(match => {
      const item = titles.get(match.id);
      return item ? [{ title: item, description: match.short_reason, reason: match.explanation,
        recommendationSource: match.retrieval_sources.join(',') }] : [];
    });
  }
  return <section><div className="section-head"><h2>{title}</h2><p>{weekly
    ? 'A saved, personalized set stays steady until the week changes or you refresh it.'
    : 'Fresh picks from your current taste profile.'}</p></div>
    {weekly && <>
      <nav className="weekly-discovery-controls" aria-label="Weekly discovery style">
        <Link href="/discover?view=weekly" aria-current={exploration === 'familiar' ? 'page' : undefined}>Taste ranked</Link>
        <Link href="/discover?view=weekly&explore=more" aria-current={exploration === 'more' ? 'page' : undefined}>Explore further</Link>
      </nav>
      <ActionForm action={refreshWeeklyDiscoveries} label="Refresh this week">
        <input type="hidden" name="force" value="1" />
      </ActionForm>
    </>}
    {items.length ? <Shelf title={weekly ? 'Picked for this week' : 'Picked for you'} items={items.slice(0, 12)} /> :
      <p>There are no current recommendations. Add a few ratings to shape this list.</p>}
  </section>;
}

async function PremiereRadar({ profile }: { profile?: string }) {
  const [matches, follows] = await Promise.all([personalMatches(profile, 120), profile ? followedCreators(profile) : Promise.resolve([])]);
  const titles = await titlesById(matches.map(match => match.id));
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = matches.flatMap(match => {
    const title = titles.get(match.id);
    const release = title?.releaseDate ? String(title.releaseDate).slice(0, 10) : '';
    return title && release > today ? [{ title, description: `${release} · ${match.short_reason}`, reason: match.explanation,
      recommendationSource: match.retrieval_sources.join(',') }] : [];
  }).sort((a, b) => String(a.title.releaseDate).localeCompare(String(b.title.releaseDate))).slice(0, 12);
  const followedNames = follows.filter(person => person.role === 'actor' || person.role === 'director');
  const fromFollowing = upcoming.flatMap(item => {
    const followed = followedNames.find(person => item.title.directors?.some(name => name.toLocaleLowerCase('en-US') === person.nameKey) ||
      item.title.actors?.some(name => name.toLocaleLowerCase('en-US') === person.nameKey));
    return followed ? [{ ...item, description: `From ${followed.role} ${followed.name} · ${item.description}` }] : [];
  });
  return <section><div className="section-head"><h2>Premiere Radar</h2><p>Upcoming titles already in your personalized recommendation set.</p></div>
    {fromFollowing.length > 0 && <Shelf title="Premieres from people you follow" items={fromFollowing} />}
    {upcoming.length ? <Shelf title="Coming up" items={upcoming} /> :
      <p>No upcoming release dates are available in your current recommendations. <Link className="cinema-text-link" href="/discover?browse=1">Browse the catalog</Link>.</p>}
  </section>;
}

async function CreatorDiscovery({ profile }: { profile?: string }) {
  if (!profile) return <p>Sign in to see creators connected to your ratings.</p>;
  const [people, follows, matches] = await Promise.all([personalPeople(profile), followedCreators(profile), personalMatches(profile, 120)]);
  const directors = displayPeople(people.directors);
  const actors = displayPeople(people.actors);
  const titles = await titlesById(matches.map(match => match.id));
  const followed = follows.filter(person => person.role === 'actor' || person.role === 'director');
  const feed = matches.flatMap(match => {
    const title = titles.get(match.id);
    if (!title) return [];
    const creator = followed.find(person => (person.role === 'director' ? title.directors : title.actors)
      ?.some(name => name.toLocaleLowerCase('en-US') === person.nameKey));
    return creator ? [{ title, reason: match.explanation, description: `New recommendation from ${creator.role} ${creator.name}`,
      recommendationSource: match.retrieval_sources.join(',') }] : [];
  }).slice(0, 12);
  return <section className="cinema-stack"><div className="section-head"><h2>Creators in your cinema</h2></div>
    <PeopleRail title={directors.label} role="director" people={directors.items} />
    <PeopleRail title={actors.label} role="actor" people={actors.items} />
    <section className="cinema-panel"><h2>Following</h2>
      {follows.length ? <div className="cinema-row">{follows.map(person => <span className="cinema-row" key={`${person.role}:${person.nameKey}`}>
        <Link className="cinema-text-link" href={person.role === 'director' ? `/discover?director=${encodeURIComponent(person.name)}` :
          person.role === 'actor' ? `/discover?actor=${encodeURIComponent(person.name)}` :
            person.role === 'writer' ? `/discover?writer=${encodeURIComponent(person.name)}` : `/discover?studio=${encodeURIComponent(person.name)}`}>
          {person.name} · {person.role}</Link>
        <ActionForm action={setCreatorFollow} label="Unfollow" inline>
          <input type="hidden" name="operation" value="unfollow" /><input type="hidden" name="role" value={person.role} />
          <input type="hidden" name="name" value={person.name} />
        </ActionForm>
      </span>)}</div> : <p>Follow creators from a title’s FilmDNA panel to shape this feed.</p>}
    </section>
    {followed.length > 0 && <Shelf title="New recommendations from creators you follow" items={feed}
      empty="No current recommendations from followed actors or directors." />}
  </section>;
}

async function CinemaRadio({ profile, seed, seedType: rawSeedType }: { profile?: string; seed: string; seedType: string }) {
  if (!profile) return <p>Sign in to start Cinema Radio from your personalized recommendations.</p>;
  const seedType = validRadioSeedType(rawSeedType);
  const seedForm = <form action="/discover" method="get" className="cinema-form radio-seed-form">
    <input type="hidden" name="view" value="radio" />
    <label>Start from<select name="seedType" defaultValue={seedType}>
      {radioSeedTypes.map(type => <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}
    </select></label>
    <label>Creator, studio, story, or collection<input name="seed" maxLength={120} required defaultValue={seed} /></label>
    <button className="cinema-button primary" type="submit">Start Cinema Radio</button>
  </form>;
  if (!seed) return <section><div className="section-head"><h2>Cinema Radio</h2></div>
    <p>Follow a verified creator or a story connection through your personalized recommendations.</p>{seedForm}</section>;
  const matches = await personalMatches(profile, 120);
  const titles = await titlesById([...matches.map(match => match.id), ...(seedType === 'title' ? [seed] : [])]);
  const source = seedType === 'title' ? titles.get(seed) : null;
  if (seedType === 'title' && !source) return <p>This title is not in the local catalog. Search Discover to choose another starting point.</p>;
  const related = matches.flatMap(match => {
    if (match.id === seed) return [];
    const title = titles.get(match.id);
    if (!title) return [];
    if (seedType !== 'title') return matchesRadioSeed(title, seedType, seed)
      ? [{ title, description: `Connected through ${seedType}: ${seed}`, reason: match.explanation,
        recommendationSource: match.retrieval_sources.join(',') }] : [];
    const shared = [...(title.themes ?? []).filter(value => source?.themes?.includes(value)),
      ...(title.genres ?? []).filter(value => source?.genres?.includes(value)),
      ...(title.directors ?? []).filter(value => source?.directors?.includes(value)),
      ...(title.actors ?? []).filter(value => source?.actors?.includes(value))];
    return shared.length ? [{ title, description: `Related through ${[...new Set(shared)].slice(0, 2).join(' · ')}`,
      reason: match.explanation, recommendationSource: match.retrieval_sources.join(',') }] : [];
  }).slice(0, 12);
  return <section><div className="section-head"><h2>Cinema Radio · {source?.title ?? seed}</h2></div>
    {seedType !== 'title' && seedForm}
    {related.length ? <Shelf title="A continuous thread through your taste" items={related} /> :
      <p>No personalized recommendations in the local catalog match this seed yet.</p>}
  </section>;
}
