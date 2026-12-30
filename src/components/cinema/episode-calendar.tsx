import Link from 'next/link';
import { and, asc, eq, sql } from 'drizzle-orm';
import { SafeImage } from '@/components/cinema/safe-image';
import { Panel } from '@/components/cinema/ui';
import { media, mediaProviderMetadata } from '@/lib/db/schema';
import { getDatabase } from '@/lib/db/connection';

type Episode = {
  id: number;
  name: string;
  season: number;
  number: number | null;
  airdate: string | null;
  airtime: string | null;
  runtime: number | null;
  summary: string | null;
  episodeImageUrl: string | null;
};

export async function EpisodeCalendar() {
  const db = getDatabase();
  const rows = db ? await db.select({ mediaId: media.id, title: media.title, payload: mediaProviderMetadata.payload })
    .from(mediaProviderMetadata).innerJoin(media, eq(media.id, mediaProviderMetadata.mediaId))
    .where(and(eq(mediaProviderMetadata.provider, 'tvmaze'), eq(media.kind, 'series'),
      eq(mediaProviderMetadata.status, 'complete'))) : [];
  const dateBounds = db ? await db.execute<{ today: string; cutoff: string }>(sql`
    SELECT CURRENT_DATE::text AS today, (CURRENT_DATE - 14)::text AS cutoff
  `) : { rows: [] as { today: string; cutoff: string }[] };
  const today = dateBounds.rows[0]?.today ?? '9999-12-31';
  const cutoff = dateBounds.rows[0]?.cutoff ?? '0000-01-01';
  const episodes = rows.flatMap(row => {
    const payload = row.payload as { episodes?: Episode[]; network?: string; webChannel?: string };
    return (payload.episodes ?? []).filter(episode => episode.airdate && episode.airdate >= cutoff)
      .map(episode => ({ ...episode, seriesId: row.mediaId, seriesTitle: row.title,
        network: payload.network ?? payload.webChannel ?? null }));
  }).sort((a, b) => (a.airdate ?? '').localeCompare(b.airdate ?? '')
    || (a.airtime ?? '').localeCompare(b.airtime ?? '') || a.seriesTitle.localeCompare(b.seriesTitle));
  const upcoming = episodes.filter(episode => (episode.airdate ?? '') >= today);
  const recent = episodes.filter(episode => (episode.airdate ?? '') < today).slice(-20).reverse();
  const shown = [...upcoming.slice(0, 40), ...recent];

  return <>
    {shown.length ? <section className="cinema-stack">
      <div className="section-head"><h2>Upcoming episodes</h2><p>{upcoming.length} listed</p></div>
      {shown.map(episode => <EpisodeCard key={episode.seriesId + ':' + episode.id} episode={episode} />)}
    </section> : <Panel title="Upcoming episodes">
      <p>No future episodes are currently available from cached TVmaze schedules.</p>
    </Panel>}
    {recent.length > 0 && <section className="cinema-stack">
      <div className="section-head"><h2>Recently aired</h2><p>Last 14 days</p></div>
      {recent.map(episode => <EpisodeCard key={episode.seriesId + ':' + episode.id} episode={episode} />)}
    </section>}
    <p className="cinema-meta">Schedule data is provided by <a href="https://www.tvmaze.com/" rel="noreferrer">TVmaze</a> under CC BY-SA. Times are shown as supplied by the broadcaster or service.</p>
  </>;
}

export async function UpcomingEpisodesFromCatalog() {
  const db = getDatabase();
  const nextAirDate = sql<string | null>`${mediaProviderMetadata.payload}->'nextEpisode'->>'airdate'`;
  const rows = db ? await db.select({
    mediaId: media.id, title: media.title, payload: mediaProviderMetadata.payload, airdate: nextAirDate,
  }).from(mediaProviderMetadata).innerJoin(media, eq(media.id, mediaProviderMetadata.mediaId))
    .where(and(eq(mediaProviderMetadata.provider, 'tvmaze'), eq(mediaProviderMetadata.status, 'complete'),
      eq(media.kind, 'series'), sql`${nextAirDate} >= CURRENT_DATE::text`))
    .orderBy(asc(nextAirDate), asc(media.title)).limit(6) : [];
  const entries = rows.flatMap(row => {
    const airdate = row.airdate;
    const payload = row.payload as { nextEpisode?: { name?: unknown; airtime?: unknown } };
    const episode = payload.nextEpisode;
    if (!airdate || typeof episode?.name !== 'string') return [];
    return [{ ...row, airdate, name: episode.name, airtime: typeof episode.airtime === 'string' ? episode.airtime : null }];
  });
  return <section className="premiere-episodes">
    <div className="section-head"><h2>Next episodes</h2><Link className="cinema-text-link" href="/diary?view=calendar">Open TV schedule</Link></div>
    {entries.length ? <ul>{entries.map(episode => <li key={episode.mediaId}>
      <Link href={`/catalog/${episode.mediaId}`} prefetch={false}><strong>{episode.title}</strong><span>{episode.name}</span>
        <time dateTime={episode.airdate}>{episode.airdate}{episode.airtime ? ` · ${episode.airtime}` : ''}</time></Link>
    </li>)}</ul> : <p className="cinema-meta">No upcoming episodes are available from the cached schedules.</p>}
  </section>;
}

function EpisodeCard({ episode }: { episode: Episode & { seriesId: string; seriesTitle: string; network: string | null } }) {
  const episodeNumber = episode.number == null ? `Season ${episode.season}` : `S${episode.season} · E${episode.number}`;
  return <article className="cinema-panel cinema-row">
    {episode.episodeImageUrl && <SafeImage alt="" src={episode.episodeImageUrl} mediaId={episode.seriesId}
      assetType="episode" queuePriority={6} width={160} height={90} className="rounded" />}
    <div className="cinema-stack">
      <Link href={`/catalog/${episode.seriesId}`} prefetch={false} className="cinema-text-link">{episode.seriesTitle}</Link>
      <h3>{episodeNumber} · {episode.name}</h3>
      <p className="cinema-meta">{episode.airdate}{episode.airtime ? ` · ${episode.airtime} (network time)` : ''}{episode.network ? ` · ${episode.network}` : ''}{episode.runtime ? ` · ${episode.runtime} min` : ''}</p>
      {episode.summary && <p>{episode.summary}</p>}
    </div>
  </article>;
}
