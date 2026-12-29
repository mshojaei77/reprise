import Link from 'next/link';
import { Suspense } from 'react';
import { Hero, Shelf, metadata } from '@/components/cinema/ui';
import { SafeImage } from '@/components/cinema/safe-image';
import { CardActions } from '@/components/cinema/card-actions';
import { PeopleRail } from '@/components/cinema/people-rail';
import { activeProfile } from '@/lib/local-session';
import { activity, artwork, param, titlesById, type Params } from '@/lib/cinema/catalog';
import { personalMatches } from '@/lib/cinema/discovery';
import { displayPeople, personalPeople } from '@/lib/cinema/people';
import { tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { revisitCandidates } from '@/lib/cinema/revisit';
import { RatingBadge } from '@/components/cinema/ui';
import { artworkFallbackSources } from '@/lib/providers/resolve-field';
import { MixCovers } from '@/components/cinema/mix-covers';
import { filterSessionCandidates } from '@/lib/cinema/session-intent';
import { homeShelfOrder } from '@/lib/cinema/discovery-analytics';

export default async function Home({ searchParams }: { searchParams: Promise<Params> }) {
  const [profile, params] = await Promise.all([activeProfile(), searchParams]);
  return <main className="cinema-page home-screen">
    {profile ? <>
      <div className="home-layout">
        <div className="home-primary">
          <Suspense fallback={<div className="cinema-skeleton hero-skeleton" aria-label="Loading your picks" role="status" />}>
            <NextWatch profile={profile} params={params} />
          </Suspense>
          <Suspense fallback={null}><HomeArchive profile={profile} /></Suspense>
        </div>
        <Suspense fallback={<aside className="home-taste-sidebar cinema-skeleton" aria-label="Loading your taste" />}>
          <HomeTasteSidebar profile={profile} />
        </Suspense>
      </div>
    </> : <Hero featured title="Discover your next favorite." label="Your personal cinema">
      <Link className="cinema-button primary" href="/discover">Discover films and series</Link>
    </Hero>}
  </main>;
}

async function NextWatch({ profile, params }: { profile: string; params: Params }) {
  const kind = param(params, 'kind');
  const mood = param(params, 'mood', 80).toLocaleLowerCase('en-US');
  const requestedMinutes = Number(param(params, 'minutes'));
  const minutes = Number.isInteger(requestedMinutes) && requestedMinutes >= 30 && requestedMinutes <= 600
    ? requestedMinutes : null;
  const exploration = param(params, 'explore') === 'more' ? 'more' : 'familiar';
  const intentActive = Boolean(kind || mood || minutes || param(params, 'explore'));
  const [matches, shelfOrder] = await Promise.all([
    personalMatches(profile, intentActive ? 120 : 18), homeShelfOrder(profile),
  ]);
  const titles = await titlesById(matches.map(match => match.id));
  const eligible = filterSessionCandidates(matches.flatMap(match => {
    const title = titles.get(match.id);
    return title ? [{ title, match, redundancy: match.redundancy, rerank_score: match.rerank_score }] : [];
  }), { kind, mood, minutes, exploration });
  const picks = eligible.slice(0, 18).map(({ title, match }) => ({
    title, description: match.short_reason, reason: match.explanation,
    recommendationSource: match.retrieval_sources.join(','),
  }));
  const featured = picks[0];
  const primaryShelf = picks.slice(1, 12);
  const primaryIds = new Set([featured?.title.id, ...primaryShelf.map(item => item.title.id)]);
  const lessRedundant = filterSessionCandidates(eligible, { kind, mood, minutes, exploration: 'more' });
  const explorationItems = [
    ...lessRedundant.flatMap(({ title, match }) => primaryIds.has(title.id) ? [] : [{ title,
      description: match.short_reason, reason: match.explanation, recommendationSource: match.retrieval_sources.join(',') }]),
    ...picks.slice(12).filter(item => !primaryIds.has(item.title.id)),
  ].slice(0, 6);
  return <>
    {featured ? <Hero title={featured.title.title} label={intentActive ? 'Tonight’s Mix · Your cinema' : 'Your Cinema · Tonight’s pick'} featured mediaId={featured.title.id}
      image={await artwork(featured.title.id, true) ?? featured.title.backdropUrl}

      posterFallbackSources={artworkFallbackSources('poster', [
        { provider: 'omdb', source: featured.title.omdbPosterUrl },
        { provider: 'fanart', source: featured.title.fanartPosterUrl },
      ])}
      backdropFallbackSources={artworkFallbackSources('backdrop', [
        { provider: 'fanart', source: featured.title.fanartBackdropUrl },
      ])}>
      <p className="cinema-meta">{metadata(featured.title)}</p>
      <p className="hero-reason">{featured.description}</p>
      <RatingBadge title={featured.title} prominent />
      <div className="cinema-row">
        <Link className="cinema-button primary" href={`/catalog/${featured.title.id}`} prefetch={false}>Explore title</Link>
        <CardActions compact id={featured.title.id} title={featured.title.title} context="discovery" watched={false} saved={false} revisit={false}
          exposureSurface="home_hero" recommendationSource={featured.recommendationSource} position={0} reason={featured.reason} />
      </div>
    </Hero> : <Hero title={intentActive ? 'No match for this session yet' : 'Find your next watch'}
      label={intentActive ? 'Tonight’s Mix' : 'Your cinema'} featured>
      <Link className="cinema-button primary" href={intentActive ? '/' : '/discover'}>
        {intentActive ? 'Clear session intent' : 'Explore the catalog'}
      </Link>
    </Hero>}
    <details className="cinema-panel session-intent" open={intentActive}>
      <summary>Set tonight’s mood, time and format</summary>
      <p>These filters only shape this session. They do not change your saved Cinema DNA.</p>
      <form className="cinema-filters" action="/" method="get">
        <label>Format<select name="kind" defaultValue={kind}>
          <option value="">Any</option><option value="movie">Movies</option><option value="series">TV series</option><option value="anime">Anime</option>
        </select></label>
        <label>Mood or story<input name="mood" maxLength={80} defaultValue={param(params, 'mood')}
          placeholder="Use metadata such as mystery or revenge" /></label>
        <label>Minutes available<input name="minutes" type="number" min="30" max="600" step="15"
          defaultValue={minutes ?? ''} placeholder="120" /></label>
        <label>Exploration<select name="explore" defaultValue={exploration}>
          <option value="familiar">Stay close to my taste</option><option value="more">Try a new lane</option>
        </select></label>
        <button className="cinema-button primary" type="submit">Tune tonight’s mix</button>
      </form>
    </details>
    <Suspense fallback={null}><MixCovers profile={profile} /></Suspense>
    {shelfOrder.map(section => section === 'recommendations'
      ? <Shelf key={section} title="Discover your next favorite" items={primaryShelf} />
      : <Shelf key={section} title="Explore another side of your taste" items={explorationItems} wide />)}
  </>;
}

async function HomeArchive({ profile }: { profile: string }) {
  const [revisits, recent] = await Promise.all([revisitCandidates(profile, 3), activity(profile, 5)]);
  const titles = await titlesById([...revisits.map(item => item.id), ...recent.map(item => item.title.id)]);
  return <>
    {revisits.length > 0 && <><Shelf title="Rewatch" caption="A short list from your ratings"
      items={revisits.flatMap(item => {
        const title = titles.get(item.id);
        return title ? [{ title, state: item.state, context: 'rewatch' as const }] : [];
      })} /><Link className="cinema-text-link" href="/rewatches">See revisit picks</Link></>}
    {recent.length > 0 && <section><div className="section-head"><h2>Recent activity</h2>
      <Link href="/diary?scope=activity">See all activity</Link></div>
      <ul className="recent-cards">{await Promise.all(recent.map(async ({ event, title }) => {
        const image = await artwork(title.id) ?? titles.get(title.id)?.posterUrl;
        const rating = typeof event.context.rating === 'number' && event.kind.startsWith('rating_') ? event.context.rating : null;
        const label = rating ? `Rated ${rating}/10` : ({
          watch_completed: 'Watched', rewatch_completed: 'Rewatched', watch_date_unknown: 'Confirmed viewing',
          favorite_added: 'Loved', watchlist_added: 'Saved',
        } as Record<string, string>)[event.kind] ?? 'Rated';
        return <li key={event.id}><Link href={`/catalog/${title.id}`} prefetch={false}>
          <span className="recent-image">{image && <SafeImage alt="" src={image} mediaId={title.id} assetType="poster" queuePriority={6}
            fallbackSources={artworkFallbackSources('poster', [
              { provider: 'omdb', source: titles.get(title.id)?.omdbPosterUrl },
              { provider: 'fanart', source: titles.get(title.id)?.fanartPosterUrl },
            ])}
            fill unoptimized sizes="48px" />}</span>
          <span><strong>{title.title}</strong><small>{label} · {event.occurredAt.toISOString().slice(0, 10)}</small></span>
        </Link></li>;
      }))}</ul></section>}
  </>;
}

async function HomeTasteSidebar({ profile }: { profile: string }) {
  const [taste, people] = await Promise.all([tasteSnapshot(profile), personalPeople(profile)]);
  const motifs = taste.storyInterests.slice(0, 4);
  const titles = await titlesById(motifs.map(item => item.representativeMediaId));
  const directors = displayPeople(people.directors);
  const actors = displayPeople(people.actors);
  return <aside className="home-taste-sidebar">
    <header className="taste-sidebar-heading"><span className="eyebrow">Cinema DNA</span>
      <p>{taste.summary}</p></header>
    <section className="sidebar-story-section">
      <div className="section-head"><h3>Your stories</h3></div>
      {motifs.length ? <div className="sidebar-story-grid">{await Promise.all(motifs.map(async interest => {
        const title = titles.get(interest.representativeMediaId);
        const backdrop = title ? await artwork(title.id, true) ?? title.backdropUrl : null;
        const image = backdrop ?? (title ? await artwork(title.id) ?? title.posterUrl : interest.representativeArtwork);
        return <Link key={interest.canonicalThemeId} className="sidebar-story-tile"
          href={`/discover?story=${encodeURIComponent(interest.canonicalThemeId)}`}>
          {image && <SafeImage alt="" src={image} mediaId={title?.id} assetType={backdrop ? 'backdrop' : 'poster'} queuePriority={2}
            fallbackSources={backdrop ? artworkFallbackSources('backdrop', [
              { provider: 'fanart', source: title?.fanartBackdropUrl },
            ]) : artworkFallbackSources('poster', [
              { provider: 'omdb', source: title?.omdbPosterUrl },
              { provider: 'fanart', source: title?.fanartPosterUrl },
            ])}
            fill unoptimized sizes="140px" loading="lazy" />}
          <strong>{interest.displayLabel}</strong>
        </Link>;
      }))}</div> : <p className="cinema-meta">Your story interests are taking shape.</p>}
    </section>
    <PeopleRail title={directors.label} role="director" people={directors.items} compact />
    <PeopleRail title={actors.label} role="actor" people={actors.items} compact />
    <footer className="taste-sidebar-actions">
      <Link href="/taste?edit=1">Refine your taste</Link>
      <Link href="/taste">View full profile</Link>
    </footer>
  </aside>;
}
