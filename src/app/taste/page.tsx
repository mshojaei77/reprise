import { SafeImage } from '@/components/cinema/safe-image';
import Link from 'next/link';
import { Suspense } from 'react';
import { FiSliders } from 'react-icons/fi';
import { PeopleRail } from '@/components/cinema/people-rail';
import { activeProfile } from '@/lib/local-session';
import { artwork, titlesById } from '@/lib/cinema/catalog';
import { explicitPreferences, isPersonalAccount, signals, tastePreferencesReviewed } from '@/lib/cinema/personal';
import { displayPeople, personalPeople } from '@/lib/cinema/people';
import { combinePreferenceOptions, initialPreferenceReview } from '@/lib/cinema/preference-catalog';
import { tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { Hero, Panel, Shelf } from '@/components/cinema/ui';
import { artworkFallbackSources } from '@/lib/providers/resolve-field';
import { TastePreferenceEditor, TasteQuickControls } from '@/components/cinema/taste-preference-editor';
import { textualTasteStatements } from '@/lib/cinema/textual-taste';
import { activeTastePreferences } from '@/lib/cinema/taste-model';
import { CommunityAlignment } from '@/components/cinema/community-alignment';
import { comparePersonalCommunityRatings } from '@/lib/cinema/community-relative';

export default function Taste({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Suspense fallback={<TastePagePending />}><TasteContent searchParams={searchParams} /></Suspense>;
}

async function TasteContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [profile, params] = await Promise.all([activeProfile(), searchParams]);
  const edit = params.edit === '1';
  return <main className="cinema-page">
    <header className="sr-only"><span>Your cinematic identity</span>
      <h1>Cinema DNA</h1></header>
    {profile ? <Suspense fallback={<div className="cinema-skeleton hero-skeleton" role="status" aria-label="Loading core interests" />}>
      <TastePortrait profile={profile} edit={edit} />
    </Suspense> : <Link className="cinema-button primary" href="/profile">Sign in</Link>}
  </main>;
}

function TastePagePending() {
  return <main className="cinema-page">
    <header className="sr-only"><span>Your cinematic identity</span><h1>Cinema DNA</h1></header>
    <div className="cinema-skeleton hero-skeleton" role="status" aria-label="Loading core interests" />
  </main>;
}

async function TastePreferences({ profile }: { profile: string }) {
  const [history, saved, isPersonal, reviewed] = await Promise.all([
    signals(profile), explicitPreferences(profile), isPersonalAccount(profile), tastePreferencesReviewed(profile),
  ]);
  const current = activeTastePreferences(saved)
    .map(item => ({ dimension: item.dimension, value: item.value, state: item.state,
      horizon: item.horizon, expiresAt: item.expiresAt }));
  const initial = initialPreferenceReview(current, reviewed, isPersonal);
  const options = combinePreferenceOptions(initial, history.filter(item => !item.state.tasteExcluded));
  const showSuggestions = isPersonal && !reviewed && !saved.length;
  return <section id="preferences" className="narrow-panel"><Panel title="Refine your taste">
    <p>{showSuggestions ? 'Suggested selections are not saved until you confirm them.' :
      'These choices influence discovery without rewriting ratings or learned evidence.'}</p>
    <TastePreferenceEditor options={options} initial={initial} />
  </Panel></section>;
}

async function TastePortrait({ profile, edit }: { profile: string; edit: boolean }) {
  const [{ history, preferences, summary, storyInterests, taste }, personal, reviewed, people] = await Promise.all([
    tasteSnapshot(profile), isPersonalAccount(profile), tastePreferencesReviewed(profile), personalPeople(profile),
  ]);
  const suggested = personal && !reviewed && !preferences.length;
  const selected = initialPreferenceReview(preferences, reviewed, personal);
  const byId = new Map(history.map(item => [item.id, item]));
  const representativeIds = storyInterests.slice(0, 18).map(item => item.representativeMediaId);
  const supportingIds = storyInterests.slice(0, 6).flatMap(item => item.supportingTitleIds);
  const titleIds = [...new Set([...representativeIds, ...supportingIds])];
  const titles = await titlesById(titleIds);
  const heroInterest = storyInterests.find(item => titles.has(item.representativeMediaId));
  const heroTitle = heroInterest ? titles.get(heroInterest.representativeMediaId) : undefined;
  const heroImage = heroTitle ? await artwork(heroTitle.id, true) ?? heroTitle.backdropUrl ?? heroTitle.posterUrl
    : heroInterest?.representativeArtwork ?? null;
  const directors = displayPeople(people.directors);
  const actors = displayPeople(people.actors);
  const evidenceInterests = taste.positiveInterests.filter(item =>
    ['genre', 'subgenre', 'theme', 'combination', 'writer', 'studio', 'network', 'country', 'franchise', 'character',
      'animeTheme', 'animeDemographic'].includes(item.dimension)).slice(0, 10);
  const dimensionLabel: Record<string, string> = {
    genre: 'genre', subgenre: 'story form', theme: 'story', combination: 'genre combination', writer: 'writer',
    studio: 'studio', network: 'network', country: 'production country', franchise: 'franchise', character: 'character',
    animeTheme: 'anime theme', animeDemographic: 'anime demographic',
  };
  const textualTaste = textualTasteStatements(taste, preferences);
  const communityComparisons = comparePersonalCommunityRatings(history.map(item => ({
    mediaId: item.id, kind: item.kind, personalRating: item.state.rating, observations: item.communityRatings,
  })));
  const groups = [
    { title: 'Stories you enjoy', categories: new Set(['story-theme', 'narrative-pattern']) },
    { title: 'Worlds you return to', categories: new Set(['setting-world']) },
    { title: 'Characters you connect to', categories: new Set(['character-archetype']) },
  ];
  return <div className="taste-page-layout"><div className="taste-main-column">
    <Hero title="Your Personal Cinematic Identity" label="Cinema DNA" image={heroImage} mediaId={heroTitle?.id} heading="h2" featured>
      <p>{summary}</p>
      <p>{suggested ? 'Review the suggested interests and make this profile yours.' : 'The stories, worlds, and characters that speak to you.'}</p>
      <Link className="cinema-button primary" href="/taste?edit=1"><FiSliders /> Shape your taste</Link>
    </Hero>
    <section>
      <div className="section-head"><h2>{suggested ? 'Suggested for you to review' : 'Selected by you'}</h2></div>
      {selected.length ? <div className="taste-interest-chips">{selected.map(item =>
        <span className="taste-interest-chip" key={`${item.dimension}:${item.value}`}>{item.value}
          {!suggested && (item.state === 'less' || item.state === 'excluded') && <small>{item.state === 'less' ? 'Show less' : 'Excluded'}</small>}
      </span>)}</div> : <p>No selected interests yet.</p>}
    </section>
    {groups.map(group => {
      const items = storyInterests.filter(item => group.categories.has(item.semanticCategory)).slice(0, 6);
      return <section key={group.title}>
        <div className="section-head"><h2>{group.title}</h2></div>
        {items.length ? <div className="motif-tiles">{items.map(interest => {
          const title = titles.get(interest.representativeMediaId);
          const image = title ? title.backdropUrl ?? title.posterUrl : interest.representativeArtwork;
          const posterFallbacks = title?.backdropUrl ? artworkFallbackSources('backdrop', [
            { provider: 'fanart', source: title.fanartBackdropUrl },
          ]) : artworkFallbackSources('poster', [
            { provider: 'omdb', source: title?.omdbPosterUrl },
            { provider: 'fanart', source: title?.fanartPosterUrl },
          ]);
          return <Link key={interest.canonicalThemeId} className="motif-tile"
            href={`/discover?story=${encodeURIComponent(interest.canonicalThemeId)}`}>
            {image && <SafeImage alt="" src={image} mediaId={title?.id} assetType={title?.backdropUrl ? 'backdrop' : 'poster'}
              queuePriority={2} fallbackSources={posterFallbacks}
              fill unoptimized sizes="(max-width: 760px) 50vw, 350px" loading="lazy" />}
            <strong>{interest.displayLabel}</strong>
          </Link>;
        })}</div> : <p>These story patterns are still taking shape.</p>}
      </section>;
    })}
    <PeopleRail title={directors.label} role="director" people={directors.items} />
    <PeopleRail title={actors.label} role="actor" people={actors.items} />
    <CommunityAlignment comparisons={communityComparisons} />
    <section>
      <div className="section-head"><h2>Patterns across your highly rated titles</h2></div>
      {evidenceInterests.length ? evidenceInterests.map(item => <details className="cinema-panel" key={`${item.dimension}:${item.value}`}>
        <summary>{item.value} · {dimensionLabel[item.dimension] ?? 'interest'} · {item.independentPositiveTitleCount} independent highly rated {item.independentPositiveTitleCount === 1 ? 'title' : 'titles'}</summary>
        {item.supportingTitles.length > 0 && <p>Examples: {item.supportingTitles.join(' · ')}</p>}
        {item.conflictingTitles.length > 0 && <p>Mixed experiences: {item.conflictingTitles.join(' · ')}</p>}
      </details>) : <p>Your positive feature patterns are still taking shape.</p>}
    </section>
    <Panel title="Your taste, in words">
      <p>These statements are derived from the same numerical profile and can be changed through your explicit preferences.</p>
      {textualTaste.length ? textualTaste.map(statement => <details className="cinema-panel" key={statement.id}>
        <summary>{statement.text}</summary>
        {statement.supportingTitles.length > 0 && <p>Supporting titles: {statement.supportingTitles.join(' · ')}</p>}
        {statement.conflictingTitles.length > 0 && <p>Mixed or lower-rated examples: {statement.conflictingTitles.join(' · ')}</p>}
        <p className="cinema-meta">{statement.kind === 'explicit' ? 'Explicit preference' : 'Learned from saved ratings'}</p>
      </details>) : <p>No evidence-backed taste statements are ready yet.</p>}
    </Panel>
    <Shelf title="Movies and TV series behind your stories" items={[...titles.values()].slice(0, 12).map(title => ({
      title, state: byId.get(title.id)?.state, showFeedback: false,
    }))} />
    <details className="cinema-panel"><summary>Genres, formats, and rating evidence</summary>
      <div className="taste-evidence-terms">{taste.positiveInterests
        .filter(item => ['genre', 'mediaType', 'language', 'era'].includes(item.dimension))
        .slice(0, 16).map(item => <span key={`${item.dimension}:${item.value}`}>{item.value}</span>)}</div>
    </details>
    <details className="cinema-panel"><summary>How Watchify understands your taste</summary>
      <p>Ratings, likes and favorites inform the profile. Related episodes and franchise entries receive less weight together so they don’t crowd out unrelated work.</p>
      <p>Story interests combine normalized catalog keywords and plot language with personal ratings. Model: {taste.version}.</p>
      <ul>{storyInterests.map(interest => <li key={interest.canonicalThemeId}>
        {interest.displayLabel} — independent support {interest.independentSupport}; confidence {interest.evidenceConfidence.toFixed(2)}
      </li>)}</ul>
      <Link className="cinema-text-link" href="/statistics">Explore your rating statistics</Link>
    </details>
  </div>
  <aside className="taste-page-inspector">
    {edit ? <><TastePreferences profile={profile} />
      <Link className="cinema-text-link" href="/taste">Done editing</Link></> : <>
      <Panel title="Shape your taste">
        {suggested && <p className="cinema-meta">Suggested interests · awaiting your review</p>}
        <p>Steer recommendations without rewriting your ratings or viewing history.</p>
        {taste.positiveInterests.length ? <TasteQuickControls suggestions={taste.positiveInterests.slice(0, 4).map(item => ({
          dimension: item.dimension, value: item.value,
        }))} initial={preferences} /> : <p>No learned interests are ready for a quick adjustment.</p>}
        <Link className="cinema-button primary" href="/taste?edit=1"><FiSliders /> Edit interests</Link>
      </Panel>
      <Panel title="Signals and provenance">
        <ul className="taste-signal-list">
          <li><strong>Ratings</strong><span>Core evidence for what resonates.</span></li>
          <li><strong>Rewatches</strong><span>Repeated viewing can strengthen lasting interests.</span></li>
          <li><strong>Explicit preferences</strong><span>Your choices can shape discovery directly.</span></li>
        </ul>
        <p className="cinema-meta">Taste model {taste.version}</p>
      </Panel>
    </>}
  </aside>
  </div>;
}
