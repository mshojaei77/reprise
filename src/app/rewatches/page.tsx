import Link from 'next/link';
import { Suspense } from 'react';
import { Hero, Shelf, metadata } from '@/components/cinema/ui';
import { activeProfile } from '@/lib/local-session';
import { artwork, titlesById } from '@/lib/cinema/catalog';
import { tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { getRewatches } from '@/lib/cinema/rewatches';
import { revisitCandidates } from '@/lib/cinema/revisit';
import { isAutomaticRevisitEligible } from '@/lib/cinema/revisit-policy';

export default async function Rewatches() {
  const profile = await activeProfile();
  return <main className="cinema-page revisit-screen">
    <h1 className="sr-only">Rewatch</h1>

    {profile ? <>
      <Suspense fallback={<div className="cinema-skeleton hero-skeleton" role="status" aria-label="Loading revisit picks" />}>
        <RevisitShelves profile={profile} />
      </Suspense></> : <Link className="cinema-button primary" href="/profile">Sign in</Link>}
  </main>;
}

async function RevisitShelves({ profile }: { profile: string }) {
  const [{ history }, picks, dated] = await Promise.all([tasteSnapshot(profile), revisitCandidates(profile), getRewatches(profile)]);
  const eligible = history.filter(item => !item.state.hidden && !item.state.notInterested);
  const queue = eligible.filter(item => item.state.wantsToRewatch).slice(0, 8);
  const queueIds = new Set(queue.map(item => item.id));
  const states = new Map(eligible.map(item => [item.id, item.state]));
  const ranked = dated.recommendations.filter(item => {
    const state = states.get(item.mediaId);
    return Boolean(state?.lastWatchedAt && !queueIds.has(item.mediaId) &&
      isAutomaticRevisitEligible(state, false));
  });
  const rankedIds = new Set(ranked.map(item => item.mediaId));
  const rated = picks.filter(item => !queueIds.has(item.id) && !rankedIds.has(item.id));
  const shown = new Set([...queueIds, ...rankedIds, ...rated.map(item => item.id)]);
  const confirmed = eligible.filter(item => item.state.watchCount > 0 &&
    !['started', 'paused', 'abandoned'].includes(item.state.viewingStatus ?? '') &&
    !shown.has(item.id)).slice(0, 8);
  const titles = await titlesById([...queue, ...rated, ...confirmed].map(item => item.id).concat(ranked.map(item => item.mediaId)));
  const firstId = queue[0]?.id ?? ranked[0]?.mediaId ?? rated[0]?.id ?? confirmed[0]?.id;
  const featured = firstId ? titles.get(firstId) : undefined;
  const [featuredPoster, featuredBackdrop] = featured
    ? await Promise.all([artwork(featured.id), artwork(featured.id, true)]) : [null, null];
  const cards = (ids: string[]) => ids.flatMap(id => {
    const title = titles.get(id);
    return title ? [{ title, state: states.get(id), context: 'rewatch' as const, description: [states.get(id)?.rating != null && `Rated ${states.get(id)?.rating}/10`, states.get(id)?.lastWatchedAt && `Last watched ${new Date(states.get(id)!.lastWatchedAt!).toISOString().slice(0,10)}`].filter(Boolean).join(' · ') }] : [];
  });
  return <>
    <Hero title="What familiar cinema deserves another viewing?" label="Rewatch" heading="h2" mediaId={featured?.id} className="rewatch-hero"
      image={featuredBackdrop ?? featured?.backdropUrl ?? featuredPoster ?? featured?.posterUrl} featured>
      <p>Rediscover the movies you love and the stories worth returning to.</p>
      <Link className="cinema-text-link" href="/quick-add?mode=history">Review imported history</Link>
    </Hero>
    {featured && <details className="revisit-highlight"><summary>Featured revisit · {featured.title}</summary>
      <p>{metadata(featured)}</p>
      {states.get(featured.id)?.rating != null && <p>Your rating · {states.get(featured.id)?.rating}/10</p>}
      {states.get(featured.id)?.lastWatchedAt && <p className="cinema-meta">
        Last confirmed viewing · {new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
          .format(new Date(states.get(featured.id)!.lastWatchedAt!))}</p>}
      <Link className="cinema-button primary" href={`/catalog/${featured.id}`} prefetch={false}>Revisit title</Link>
    </details>}
    {queue.length > 0 && <Shelf title="Your revisit queue" items={cards(queue.map(item => item.id))} />}
    {ranked.length > 0 && <Shelf title="Ready for another viewing" items={cards(ranked.map(item => item.mediaId))} />}
    <Shelf title="Worth a second time" caption="Revisit ideas based on ratings. Confirm a previous viewing if you remember watching it."
      items={cards(rated.map(item => item.id))} empty={shown.size ? undefined : 'Rate a title or add one to your revisit queue to get started.'} />
    {confirmed.length > 0 && <Shelf title="Earlier confirmed viewings" caption="Ordered from your recorded viewing history."
      items={cards(confirmed.map(item => item.id))} />}
    <Link className="cinema-text-link" href="/diary">Open diary</Link>
  </>;
}
