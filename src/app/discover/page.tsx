import Link from 'next/link';
import { Suspense } from 'react';
import { FiSearch, FiSliders } from 'react-icons/fi';
import { Filter } from '@/components/cinema/filters';
import { MediaCard, Pagination, Shelf, hrefWith } from '@/components/cinema/ui';
import { SafeImage } from '@/components/cinema/safe-image';
import { PeopleRail } from '@/components/cinema/people-rail';
import { activeProfile } from '@/lib/local-session';
import { isHighRated } from '@/lib/cinema/rating-rules';
import { artwork, browseTitles, catalogFacets, hiddenGems, pageNumber, param, titlesById, type Params, type Title } from '@/lib/cinema/catalog';
import { embedQuery, personalMatches } from '@/lib/cinema/discovery';
import { displayPeople, personalPeople } from '@/lib/cinema/people';
import { tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { storyThemeOptions } from '@/lib/cinema/story-themes';
import { scoreTasteCandidate } from '@/lib/cinema/taste-model';
import { traktRelatedPicks } from '@/lib/cinema/trakt-discovery';
import { MixCovers } from '@/components/cinema/mix-covers';
import { ActionForm } from '@/components/cinema/forms';
import { refreshWeeklyDiscoveries, revokeProfileBlend, saveMovieNightVote, setCreatorFollow } from '@/lib/cinema/actions';
import { followedCreators } from '@/lib/cinema/creators';
import { AskWatchify } from '@/components/cinema/ask-watchify';
import { matchesRadioSeed, radioSeedTypes, validRadioSeedType } from '@/lib/cinema/radio-seeds';
import { weeklyDiscoveries } from '@/lib/cinema/weekly-discoveries';
import { filterSessionCandidates } from '@/lib/cinema/session-intent';
import { movieNightForProfile } from '@/lib/cinema/movie-night';
import { rankMovieNightVotes } from '@/lib/cinema/blend-ranking';
import { MovieNightControls } from '@/components/cinema/movie-night-controls';
import { UpcomingEpisodesFromCatalog } from '@/components/cinema/episode-calendar';

export default function Discover({ searchParams }: { searchParams: Promise<Params> }) {
  return <Suspense fallback={<DiscoverPagePending />}><DiscoverContent searchParams={searchParams} /></Suspense>;
}

async function DiscoverContent({ searchParams }: { searchParams: Promise<Params> }) {
  const [params, profile] = await Promise.all([searchParams, activeProfile()]);
  const query = param(params, 'q', 200);
  const view = param(params, 'view');
  const filtered = Boolean(query || ['kind', 'genre', 'year', 'runtime', 'story', 'theme', 'mood', 'language', 'director', 'actor', 'writer', 'studio', 'collection', 'sort', 'page', 'browse']
    .some(key => param(params, key)));
  const content = filtered ? <Suspense fallback={<DiscoverPending />}>
    <Results params={params} query={query} profile={profile} />
  </Suspense> : view ? <Suspense fallback={<DiscoverPending />}>
    <Explore profile={profile} view={view}
      seed={param(params, 'seed', 120)} seedType={param(params, 'seedType', 20)}
      exploration={param(params, 'explore') === 'more' ? 'more' : 'familiar'}
      params={params} archived={param(params, 'archived') === '1'} />
  </Suspense> : <Suspense fallback={<DiscoverPending />}><ExploreDefault profile={profile} /></Suspense>;
  return <main className="cinema-page discovery-page">
    <section className="discover-hero">
      {profile && !query && <Suspense fallback={null}><DiscoverHeroArtwork profile={profile} /></Suspense>}
      <header className="page-heading discover-heading"><span className="eyebrow">Discover</span><h1>Discover New Cinema</h1>
        <p>Explore movies, shows, and anime by mood, theme, style, or anything you’re curious about.</p></header>
      <form action="/discover" className="cinema-form discover-search" role="search">
        <div className="cinema-row">
          <label className="search-field"><span className="sr-only">Search movies and series</span>
            <input name="q" maxLength={200} defaultValue={query} placeholder="Try a natural-language search, e.g. “a mystery on a remote island”" /></label>
          <button className="cinema-button primary"><FiSearch /> Search</button>
        </div>
        <details><summary className="cinema-button"><FiSliders /> Sort &amp; filter</summary>
          <Suspense fallback={<p>Loading filters…</p>}><DiscoverFilters params={params} /></Suspense>
        </details>
      </form>
    </section>

    <nav className="cinema-row" aria-label="Explore the catalog">
      <Link className="cinema-button" href={hrefWith('/discover', params, { kind: '', page: '' })} aria-current={!param(params,'kind') ? 'page' : undefined}>All</Link>
      {([['movie', 'Movies'], ['series', 'TV Series'], ['anime', 'Anime']] as const).map(([kind, label]) =>
        <Link key={kind} className="cinema-button" prefetch={false}
          href={hrefWith('/discover', params, { kind, page: '' })}
          aria-current={param(params, 'kind') === kind ? 'page' : undefined}>{label}</Link>)}
      <Link className="cinema-text-link" href="/discover?browse=1" prefetch={false}>Browse all</Link>
      {filtered && <Link className="cinema-text-link" href="/discover" prefetch={false}>Clear filters</Link>}
    </nav>
    {view && <p><Link className="cinema-text-link" href="/discover">All discovery</Link></p>}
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
    <details className="cinema-panel discover-ask"><summary>Ask Watchify</summary><AskWatchify /></details>
    {content}
  </main>;
}

function DiscoverPagePending() {
  return <main className="cinema-page discovery-page">
    <section className="discover-hero">
      <header className="page-heading discover-heading"><span className="eyebrow">Discover</span>
        <h1>Discover New Cinema</h1>
        <p>Explore movies, shows, and anime by mood, theme, style, or anything you’re curious about.</p></header>
      <form action="/discover" className="cinema-form discover-search" role="search">
        <div className="cinema-row">
          <label className="search-field"><span className="sr-only">Search movies and series</span>
            <input name="q" maxLength={200} placeholder="Try a natural-language search, e.g. ‘a mystery on a remote island’" /></label>
          <button className="cinema-button primary"><FiSearch /> Search</button>
        </div>
      </form>
    </section>
    <nav className="cinema-row" aria-label="Explore the catalog">
      <Link className="cinema-button" href="/discover">All</Link>
      <Link className="cinema-button" href="/discover?kind=movie" prefetch={false}>Movies</Link>
      <Link className="cinema-button" href="/discover?kind=series" prefetch={false}>TV Series</Link>
      <Link className="cinema-button" href="/discover?kind=anime" prefetch={false}>Anime</Link>
    </nav>
    <DiscoverPending />
  </main>;
}

async function DiscoverHeroArtwork({ profile }: { profile: string }) {
  const heroMatch = (await personalMatches(profile, 1))[0];
  if (!heroMatch) return null;
  const title = (await titlesById([heroMatch.id])).get(heroMatch.id);
  const image = title ? await artwork(title.id, true) ?? title.backdropUrl ?? null : null;
  return image && title
    ? <SafeImage alt="" src={image} mediaId={title.id} assetType="backdrop" fill unoptimized sizes="100vw" />
    : null;
}

async function DiscoverFilters({ params }: { params: Params }) {
  const facets = await catalogFacets();
  return <div className="cinema-filters">
    <Filter label="Discovery focus" name="view" value={param(params, 'view')} any="All discovery" options={[
      ['mixes', 'Cinema Mixes'], ['weekly', 'Weekly Discoveries'], ['premieres', 'Premiere Radar'],
      ['creators', 'Creators'], ['blend', 'Cinema Blend'],
    ]} />
    <Filter label="Search mode" name="mode" value={param(params, 'mode') || 'semantic'}
      options={[[ 'keywords', 'Keywords' ], [ 'semantic', 'Story search' ]]} />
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
  const semantic = Boolean(query && (param(params, 'mode') || 'semantic') === 'semantic');
  const vector = semantic ? await embedQuery(query) : null;
  const rows = await browseTitles(params, query, vector);
  return <section><div className="section-head"><h2>{query ? 'Search results' : 'Browse the catalog'}</h2></div>
    {semantic && !vector && <p role="status">Story search is unavailable. Showing keyword matches.</p>}
    {rows.length ? <div className="cinema-grid">{rows.slice(0, 24).map(({ title }, position) =>
      <MediaCard key={title.id} title={title} showFeedback={Boolean(profile)} context="discovery"
        exposureSurface={query ? 'search' : 'browse'} recommendationSource={semantic ? 'semantic_search' : 'catalog'} position={position}
        eager={position < 8} />)}</div> : <p>No titles match. Try another search.</p>}
    <Pagination path="/discover" params={params} page={pageNumber(params)} more={rows.length > 24} />
  </section>;
}

function DiscoverPending() {
  return <section className="discover-pending" aria-busy="true">
    <div className="section-head"><div className="cinema-skeleton" aria-hidden="true" /></div>
    <div className="cinema-shelf" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => <div key={index} className="cinema-skeleton poster-skeleton" />)}
    </div>
  </section>;
}

async function Explore({ profile, view, seed, seedType, exploration, params, archived }: {
  profile?: string; view: string; seed: string; seedType: string; exploration: 'familiar' | 'more';
  params: Params; archived: boolean;
}) {
  if (view === 'mixes') return <MixCovers profile={profile ?? ''} limit={12} includeArchived={archived} />;
  if (view === 'weekly') return <RecommendationView profile={profile} title="Weekly Discoveries" weekly exploration={exploration} />;
  if (view === 'premieres') return <PremiereRadar profile={profile} />;
  if (view === 'creators') return <CreatorDiscovery profile={profile} />;
  if (view === 'radio') return <CinemaRadio profile={profile} seed={seed} seedType={seedType} />;
  if (view === 'blend') return <MovieNight profile={profile} params={params} exploration={exploration} />;
  return <ExploreDefault profile={profile} />;
}

async function ExploreDefault({ profile }: { profile?: string }) {
  const matches = await personalMatches(profile, 12);
  const titles = await titlesById(matches.map(item => item.id));
  const picks = matches.flatMap(item => {
    const title = titles.get(item.id);
    return title ? [{ title, description: item.short_reason, reason: item.explanation,
      recommendationSource: item.retrieval_sources.join(',') }] : [];
  });
  const firstRecommendations = picks.slice(0, 12);
  const primaryIds = firstRecommendations.map(item => item.title.id);
  const today = new Date().toISOString().slice(0, 10);
  const premieres = firstRecommendations.flatMap(item => {
    const releaseDate = item.title.releaseDate ? String(item.title.releaseDate).slice(0, 10) : '';
    return releaseDate > today ? [{ ...item, description: `${releaseDate} · ${item.description ?? ''}` }] : [];
  }).slice(0, 4);
  return <>
    <div className="discovery-rails">
    {firstRecommendations.length ? <Shelf title="Recommended for your taste" items={firstRecommendations.slice(0, 6)} eagerCount={4} />
      : <section><p>No personal recommendations are ready yet.</p><Link className="cinema-text-link" href="/discover?browse=1">Browse the catalog</Link></section>}
    {firstRecommendations.length > 6 && <Shelf title="More to explore" items={firstRecommendations.slice(6, 12)} />}
    {premieres.length > 0 && <>
      <Shelf title="Premiere Radar" caption="Upcoming releases already relevant to your taste." items={premieres} />
      <Link className="cinema-text-link" href="/discover?view=premieres">See all premieres</Link>
    </>}
    </div>
    {profile && <>
      <Suspense fallback={null}><MixCovers profile={profile} limit={4} /></Suspense>
      <Suspense fallback={null}><DiscoverWeeklyPreview profile={profile} excludedIds={primaryIds} /></Suspense>
      <Suspense fallback={null}><DiscoverNoveltyPreview profile={profile} excludedIds={primaryIds} /></Suspense>
      <Suspense fallback={null}><DiscoverThemeTiles profile={profile} /></Suspense>
      <Suspense fallback={null}><DiscoverTraktPreview profile={profile} excludedIds={primaryIds} /></Suspense>
      <Suspense fallback={null}><DiscoverHiddenGemsPreview profile={profile} excludedIds={primaryIds} /></Suspense>
      <Suspense fallback={null}><DiscoverCreatorPreview profile={profile} /></Suspense>
    </>}
  </>;
}

async function DiscoverWeeklyPreview({ profile, excludedIds }: { profile: string; excludedIds: string[] }) {
  const excluded = new Set(excludedIds);
  const items = (await weeklyDiscoveries(profile)).filter(item => !excluded.has(item.id)).slice(0, 6)
    .map(item => ({ title: item.title, description: item.description, reason: item.reason,
      recommendationSource: item.retrieval_sources.join(',') }));
  return items.length ? <section><Shelf title="Weekly Discoveries" items={items} />
    <Link className="cinema-text-link" href="/discover?view=weekly">See all weekly discoveries</Link></section> : null;
}

async function DiscoverNoveltyPreview({ profile, excludedIds }: { profile: string; excludedIds: string[] }) {
  const [matches, snapshot] = await Promise.all([personalMatches(profile, 60), tasteSnapshot(profile)]);
  const titles = await titlesById(matches.map(item => item.id));
  const items = matches.flatMap(item => {
    const title = titles.get(item.id);
    return title ? [{ title, description: item.short_reason, reason: item.explanation,
      recommendationSource: item.retrieval_sources.join(',') }] : [];
  });
  const familiar = new Set(snapshot.history.filter(item => isHighRated(item.state.rating))
    .map(item => item.language).filter(Boolean));
  const excluded = new Set(excludedIds);
  const novelty = items.filter(item => !excluded.has(item.title.id)).sort((a, b) =>
    Number(Boolean(b.title.language && !familiar.has(b.title.language))) -
    Number(Boolean(a.title.language && !familiar.has(a.title.language))) || a.title.id.localeCompare(b.title.id)).slice(0, 6);
  return <Shelf title="New perspectives" items={novelty} />;
}

async function DiscoverThemeTiles({ profile }: { profile: string }) {
  const snapshot = await tasteSnapshot(profile);
  const storyInterests = snapshot.storyInterests.slice(0, 9);
  const titles = await titlesById(storyInterests.map(interest => interest.representativeMediaId));
  const themeTiles = await Promise.all(storyInterests.map(async interest => {
    const title = titles.get(interest.representativeMediaId);
    if (!title) return null;
    const image = await artwork(title.id, true) ?? title.backdropUrl ?? await artwork(title.id) ?? title.posterUrl ?? null;
    return image ? { interest, title, image } : null;
  }));
  const tiles = themeTiles.filter((item): item is NonNullable<typeof item> => Boolean(item));
  return tiles.length ? <section className="discover-theme-section">
    <div className="section-head"><h2>Explore by Theme &amp; World</h2></div>
    <div className="discover-theme-grid">{tiles.map(({ interest, title, image }) =>
      <Link key={interest.canonicalThemeId} href={`/discover?story=${encodeURIComponent(interest.canonicalThemeId)}`} className="discover-theme-tile">
        <SafeImage alt="" src={image} mediaId={title.id} assetType={title.backdropUrl ? 'backdrop' : 'poster'} fill unoptimized
          sizes="(max-width:760px) 48vw, 15vw" loading="lazy" />
        <strong>{interest.displayLabel}</strong>
      </Link>)}</div>
  </section> : null;
}

async function DiscoverTraktPreview({ profile, excludedIds }: { profile: string; excludedIds: string[] }) {
  const excluded = new Set(excludedIds);
  const items = (await traktRelatedPicks(profile)).filter(item => !excluded.has(item.title.id))
    .map(item => ({ ...item, recommendationSource: 'trakt' }));
  return items.length ? <section><Shelf title="Related on Trakt" caption="Community related titles matched to your local catalog."
    items={items.slice(0, 6)} />
    <p className="cinema-meta">Related-title discovery from <a href="https://trakt.tv" rel="noreferrer">Trakt</a>. Your ratings stay in Watchify.</p>
  </section> : null;
}

async function DiscoverHiddenGemsPreview({ profile, excludedIds }: { profile: string; excludedIds: string[] }) {
  const [gems, snapshot] = await Promise.all([hiddenGems(profile), tasteSnapshot(profile)]);
  const excluded = new Set(excludedIds);
  const items = gems.filter(title => !excluded.has(title.id) &&
    !scoreTasteCandidate(snapshot.taste, { ...title, mediaId: title.id }, snapshot.preferences).excluded)
    .slice(0, 6).map(title => ({ title, showFeedback: true, recommendationSource: 'hidden_gems' }));
  return <Shelf title="Hidden gems" items={items} />;
}

async function DiscoverCreatorPreview({ profile }: { profile: string }) {
  const people = await personalPeople(profile);
  const directors = displayPeople(people.directors);
  const actors = displayPeople(people.actors);
  return directors.items.length || actors.items.length ? <section className="cinema-stack">
    <PeopleRail title={directors.label} role="director" people={directors.items} />
    <PeopleRail title={actors.label} role="actor" people={actors.items} />
    <Link className="cinema-text-link" href="/discover?view=creators">Explore creators in your cinema</Link>
  </section> : null;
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
    {items.length ? <Shelf title={weekly ? 'Picked for this week' : 'Picked for you'} items={items.slice(0, 12)} eagerCount={8} /> :
      <p>There are no current recommendations. Add a few ratings to shape this list.</p>}
  </section>;
}

async function MovieNight({ profile, params, exploration }: {
  profile?: string; params: Params; exploration: 'familiar' | 'more';
}) {
  if (!profile) return <p>Sign in to set up a private, two-profile Cinema Blend.</p>;
  const blend = await movieNightForProfile(profile);
  if (!blend) return <section className="cinema-panel movie-night-panel">
    <div className="section-head"><h2>Cinema Blend</h2><p>Make a fair Movie Night shortlist from two consenting local profiles.</p></div>
    <p>Both profiles must consent. Recommendations are shared only after a second signed-in profile accepts a one-time invitation.</p>
    <MovieNightControls />
  </section>;
  const rawMinutes = Number(param(params, 'blendMinutes'));
  const minutes = Number.isInteger(rawMinutes) && rawMinutes >= 30 && rawMinutes <= 600 ? rawMinutes : null;
  const sessionCandidates = filterSessionCandidates(blend.items, {
    kind: param(params, 'blendKind'), mood: param(params, 'blendMood', 80), minutes, exploration,
  });
  const { ranked: candidates, vetoed } = rankMovieNightVotes(sessionCandidates);
  return <section className="cinema-stack">
    <div className="section-head"><h2>Movie Night</h2>
      <p>Blended with {blend.partnerName}; picks appear only when both current production recommendation lists contain the title.</p>
    </div>
    <form className="cinema-filters movie-night-filters" action="/discover" method="get">
      <input type="hidden" name="view" value="blend" />
      <label>Format<select name="blendKind" defaultValue={param(params, 'blendKind')}>
        <option value="">Any</option><option value="movie">Movies</option><option value="series">TV series</option><option value="anime">Anime</option>
      </select></label>
      <label>Shared mood or story<input name="blendMood" maxLength={80} defaultValue={param(params, 'blendMood')} /></label>
      <label>Minutes available<input name="blendMinutes" type="number" min="30" max="600" step="15" defaultValue={minutes ?? ''} /></label>
      <label>Exploration<select name="explore" defaultValue={exploration}>
        <option value="familiar">Stay closer to both</option><option value="more">Try a new lane</option>
      </select></label>
      <button className="cinema-button primary" type="submit">Tune Movie Night</button>
    </form>
    <ActionForm action={revokeProfileBlend} label="Revoke shared access" confirm="Revoke this Cinema Blend for both profiles?">
      <input type="hidden" name="revoke" value="1" />
    </ActionForm>
    {vetoed.length > 0 && <p className="cinema-meta">{vetoed.length} title{vetoed.length === 1 ? '' : 's'} hidden because one profile vetoed it.</p>}
    {candidates.length ? <section className="movie-night-voting">
      <div className="section-head"><h3>Vote together</h3><p>Votes are private to this consented blend and never change either personal taste profile.</p></div>
      {candidates.slice(0, 12).map(item => {
        const myVote = profile === blend.profileAId ? item.voteA : item.voteB;
        const partnerVote = profile === blend.profileAId ? item.voteB : item.voteA;
        return <article className="cinema-panel" key={item.title.id}>
          <MediaCard title={item.title} description={item.description} reason={item.reason} showFeedback={false} />
          <p className="cinema-meta">Your vote · {myVote ?? 'Not voted'} · {blend.partnerName} · {partnerVote ?? 'Not voted'}</p>
          <ActionForm action={saveMovieNightVote} label="Save Movie Night vote" inline>
            <input type="hidden" name="blendId" value={blend.blendId} />
            <input type="hidden" name="mediaId" value={item.title.id} />
            <label>Vote<select name="vote" defaultValue={myVote ?? 'maybe'}>
              <option value="yes">Yes</option><option value="maybe">Maybe</option><option value="veto">Veto</option>
            </select></label>
          </ActionForm>
        </article>;
      })}
    </section>
      : <p>No current recommendations match both profiles and these session filters. Relax a filter or add more taste evidence.</p>}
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
    <Suspense fallback={<div className="cinema-skeleton" role="status" aria-label="Loading next episodes" />}>
      <UpcomingEpisodesFromCatalog />
    </Suspense>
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
