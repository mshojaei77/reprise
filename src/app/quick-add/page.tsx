import Link from 'next/link';
import { and, eq, inArray } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { LogForm } from '@/components/cinema/forms';
import { Empty, MediaCard, Pagination, Panel, metadata } from '@/components/cinema/ui';
import { activeProfile } from '@/lib/local-session';
import { browseTitles, pageNumber, param, titlesById, UUID, type Params } from '@/lib/cinema/catalog';
import { getDatabase } from '@/lib/db/connection';
import { interactionState } from '@/lib/db/schema';
import { artwork } from '@/lib/cinema/catalog';
import { personalMatches } from '@/lib/cinema/discovery';
import { historyImport } from '@/lib/cinema/personal';
import { QuickDeck, type DeckTitle } from '@/components/cinema/quick-deck';
import { Suspense } from 'react';
import { artworkFallbackSources } from '@/lib/providers/resolve-field';

export default async function QuickAdd({ searchParams }: { searchParams: Promise<Params> }) {
  const profile = await activeProfile();
  if (!profile) redirect('/profile');
  const params = await searchParams;
  const query = param(params, 'q');
  const requestedMode = param(params, 'mode');
  const mode = ['history', 'build-taste', 'search'].includes(requestedMode) ? requestedMode : query ? 'search' : 'discover';
  const id = param(params, 'title');
  const title = UUID.test(id) ? (await titlesById([id])).get(id) : undefined;
  const db = getDatabase();
  const [state] = title && db ? await db.select().from(interactionState).where(and(
    eq(interactionState.profileId, profile), eq(interactionState.mediaId, title.id))) : [];
  const rows = !title && mode === 'search' && query ? await browseTitles(params, query) : [];
  return <main className={title || mode === 'search' ? "cinema-page" : "cinema-page quick-screen"}>
    <header className="page-heading quick-heading"><h1>Quick Add</h1></header>
    <nav className="cinema-tabs quick-tabs" aria-label="Quick Add modes">
      {([['discover', 'Discover'], ['build-taste', 'Build my taste'], ['history', 'Review viewing history']] as const).map(([key, label]) =>
        <Link key={key} href={`/quick-add?mode=${key}`} aria-current={!title && key === mode ? 'page' : undefined}>{label}</Link>)}
    </nav>
    {title ? <div className="narrow-panel"><Panel title={title.title}><p>{metadata(title)}</p>
       <LogForm key={title.id} id={title.id} title={title.title} kind={title.kind} state={state}
         rewatch={param(params, 'rewatch') === '1'} />
      <div className="cinema-row"><Link className="cinema-text-link" href="/quick-add">Choose another title</Link>
        <Link className="cinema-text-link" href={`/catalog/${title.id}`} prefetch={false}>Open details</Link></div>
    </Panel></div> : mode === 'search' ? <>
      <form className="cinema-form cinema-panel" action="/quick-add"><input type="hidden" name="mode" value="search" /><div className="cinema-filters">
        <label className="search-field">Find a movie or series<input name="q" maxLength={100} defaultValue={query} /></label>
        <button className="cinema-button primary">Find title</button>
      </div></form>
      {rows.length ? <div className="cinema-grid">{rows.slice(0, 24).map(({ title: item }) => <MediaCard key={item.id} title={item}
        href={`/quick-add?title=${item.id}`} showFeedback={false} />)}</div> : query && <Empty><p>No titles found.</p></Empty>}
      <Pagination path="/quick-add" params={params} page={pageNumber(params)} more={rows.length > 24} />
    </> : <Suspense fallback={<div className="cinema-skeleton quick-poster-stack" role="status" aria-label="Loading cards" />}>
      <Deck profile={profile} history={mode === 'history'} buildTaste={mode === 'build-taste'} params={params} />
    </Suspense>}
  </main>;
}

async function Deck({ profile, history, buildTaste, params }: { profile: string; history: boolean; buildTaste: boolean; params: Params }) {
  const entries: Array<{ id: string; rating?: number; externalId?: string }> = history
    ? (await historyImport(profile, params, true))?.rows.flatMap(row =>
      row.mediaId ? [{ id: row.mediaId, rating: row.rating, externalId: row.externalId }] : []) ?? []
    : (await personalMatches(profile, buildTaste ? 120 : 24))
      .sort((a, b) => buildTaste ? a.redundancy - b.redundancy || b.rerank_score - a.rerank_score : 0)
      .slice(0, 16).map(row => ({ id: row.id }));
  const db = getDatabase();
  const titles = await titlesById(entries.map(item => item.id));
  const unique = [...new Map(entries.map(item => [item.id, item])).values()];
  const states = db && unique.length ? await db.select({
    mediaId: interactionState.mediaId,
    rating: interactionState.rating,
    ratingUpdatedAt: interactionState.ratingUpdatedAt,
    viewingStatus: interactionState.viewingStatus,
  }).from(interactionState).where(and(
    eq(interactionState.profileId, profile),
    inArray(interactionState.mediaId, unique.map(item => item.id)),
  )) : [];
  const stateByMedia = new Map(states.map(state => [state.mediaId, state]));
  const cards = (await Promise.all(unique.map(async (entry): Promise<DeckTitle | null> => {
    const title = titles.get(entry.id);
    if (!title) return null;
    const state = stateByMedia.get(title.id);
    return { ...entry, title: title.title, synopsis: title.overview, year: title.releaseYear,
      type: title.sourceType?.toLocaleLowerCase('en-US').includes('anime') ? 'Anime' : title.kind === 'movie' ? 'Movie' : 'TV Series',
      kind: title.kind, rating: state?.rating ?? entry.rating ?? null,
      ratingUpdatedAt: state?.ratingUpdatedAt ?? null, viewingStatus: state?.viewingStatus ?? null,
      backdrop: title.backdropUrl, image: await artwork(title.id) ?? title.posterUrl ?? null, fallbackImages: artworkFallbackSources('poster', [
        { provider: 'omdb', source: title.omdbPosterUrl },
        { provider: 'fanart', source: title.fanartPosterUrl },
      ]) };
  }))).filter(item => item !== null);
  return <QuickDeck key={`${history}:${buildTaste}:${pageNumber(params)}:${cards[0]?.id}`} cards={cards}
    history={history} buildTaste={buildTaste} next={history ? '/settings?section=history-import' : '/discover'} />;
}
