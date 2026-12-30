import Link from 'next/link';
import { Bars, Empty, Hero, Metrics, Panel } from '@/components/cinema/ui';
import { activeProfile } from '@/lib/local-session';
import { tally } from '@/lib/cinema/personal';
import { revisionCache, tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { artwork, param, titlesById, type Params } from '@/lib/cinema/catalog';
import { ratingDistribution, ratingTimeline, type RatingTimelineRange } from '@/lib/cinema/rating-analysis';
import { discoveryMetrics } from '@/lib/cinema/discovery-analytics';
import { getDatabase } from '@/lib/db/connection';
import { interactionEvents } from '@/lib/db/schema';
import { and, asc, eq, gte, inArray, lt } from 'drizzle-orm';
import { effectiveEvent, viewingKinds } from '@/lib/cinema/catalog';
import { replayWindow, summarizeReplay, type ReplayPeriod, type ReplayViewing } from '@/lib/cinema/replay';
import { isHighRated, isValidPersonalRating } from '@/lib/cinema/rating-rules';
import { comparePersonalCommunityRatings } from '@/lib/cinema/community-relative';
import { CommunityAlignment } from '@/components/cinema/community-alignment';

export default async function Statistics({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const candidate = param(params, 'range');
  const range: RatingTimelineRange = candidate === '12m' || candidate === '24m' ? candidate : 'all';
  const replayCandidate = param(params, 'period');
  const replayPeriod: ReplayPeriod = replayCandidate === 'quarter' || replayCandidate === 'year' ? replayCandidate : 'month';
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const requestedYear = Number(param(params, 'year'));
  const replayYear = Number.isInteger(requestedYear) && requestedYear >= 1870 && requestedYear <= currentYear
    ? requestedYear : currentYear;
  const defaultSlot = replayPeriod === 'month'
    ? (replayYear === currentYear ? now.getUTCMonth() + 1 : 12)
    : replayPeriod === 'quarter' ? (replayYear === currentYear ? Math.floor(now.getUTCMonth() / 3) + 1 : 4) : 1;
  const requestedSlot = Number(param(params, replayPeriod === 'month' ? 'month' : 'quarter'));
  const replaySlot = replayPeriod === 'year' ? 1
    : Number.isInteger(requestedSlot) && requestedSlot >= 1 && requestedSlot <= (replayPeriod === 'month' ? 12 : 4)
      ? requestedSlot : defaultSlot;
  const window = replayWindow(replayPeriod, replayYear, replaySlot);
  const profile = await activeProfile();
  const [data, discovery] = profile ? await Promise.all([
    summaries(profile, `statistics-v7:${range}:${replayPeriod}:${replayYear}:${replaySlot}`, range, window), discoveryMetrics(profile),
  ]) : [null, null];
  const featuredTitle = data?.heroId ? (await titlesById([data.heroId])).get(data.heroId) : undefined;
  const replayBackdrop = data?.heroId
    ? await artwork(data.heroId, true) ?? featuredTitle?.backdropUrl ?? null : null;
  return <main className="cinema-page stats-screen">
    {!data ? <Empty><Link className="cinema-text-link" href="/profile">Sign in to see your statistics</Link></Empty> : <>
      <Hero title="Statistics" label="Your cinema" mediaId={data.heroId} image={replayBackdrop ?? featuredTitle?.posterUrl} className="statistics-hero" featured>
        <p>A personal view of what you rated, watched, and returned to.</p>
        <div className="cinema-row"><span>{data.metrics[0]?.[1]} rated titles</span><span>{data.metrics[3]?.[1]} confirmed viewings</span>
          <Link className="cinema-button" href="#watchify-replay">Explore Watchify Replay</Link></div>
      </Hero>

      <div className="analytics-grid">
        <Panel title="Your cinema overview"><Metrics items={data.metrics} /></Panel>
        <Panel title="Rating distribution"><Histogram items={data.distribution} /></Panel>

        <Panel title="Rating activity">
          <nav className="timeline-range" aria-label="Rating activity date range">
            {([['12m', '12 months'], ['24m', '24 months'], ['all', 'All time']] as const).map(([key, label]) =>
              <Link key={key} href={key === 'all' ? '/statistics' : `/statistics?range=${key}`}
                aria-current={range === key ? 'page' : undefined}>{label}</Link>)}
          </nav>
          <RatingTimeline items={data.monthly} />
        </Panel>
        <Panel title="Movies and TV rated"><Bars items={data.types} /></Panel>
        <Panel title="Genres you’ve rated"><Bars items={data.genres} /></Panel>
        <Panel title="Release eras"><Bars items={data.eras} /></Panel>
        <Panel title="Directors in your highest ratings"><Bars items={data.directors} /></Panel>
        <Panel title="Original languages"><Bars items={data.languages} /></Panel>
        <Panel title="Running times"><Bars items={data.runtime} /></Panel>
      </div>
      <CommunityAlignment comparisons={data.communityComparisons} />
      <div id="watchify-replay" tabIndex={-1}><Panel title={`Watchify Replay · ${data.replay.label}`}>
        <form action="/statistics" method="get" className="replay-controls">
          <label>Replay period<select name="period" defaultValue={replayPeriod}>
            <option value="month">Monthly</option><option value="quarter">Quarterly</option><option value="year">Annual</option>
          </select></label>
          <label>Year<input name="year" type="number" min="1870" max={currentYear} defaultValue={replayYear} /></label>
          {replayPeriod === 'month' && <label>Month<select name="month" defaultValue={replaySlot}>
            {Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>
              {new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2020, index, 1)))}
            </option>)}
          </select></label>}
          {replayPeriod === 'quarter' && <label>Quarter<select name="quarter" defaultValue={replaySlot}>
            {[1, 2, 3, 4].map(quarter => <option key={quarter} value={quarter}>Q{quarter}</option>)}
          </select></label>}
          <button className="cinema-button primary" type="submit">View Replay</button>
        </form>
        {data.replay.watchEvents || data.replay.ratingCount ? <>
          <p>Based on saved ratings and dated, confirmed viewing events. Compared with {data.replay.previousLabel} where enough genre evidence exists.</p>
          <Metrics items={[
            ['Confirmed viewings', data.replay.watchEvents], ['Rewatches', data.replay.rewatches],
            ['Ratings', data.replay.ratingCount], ['Average rating', data.replay.average],
          ]} />
          {data.replay.topGenre && <p>Most-rated genre this period: <strong>{data.replay.topGenre}</strong>.</p>}
          <section className="replay-evolution" aria-label="Taste evolution">
            <h3>Taste evolution</h3>
            {data.replay.evolution.length ? <ul>{data.replay.evolution.map(item => <li key={item.genre}>
              <strong>{item.genre}</strong> ratings {item.change > 0 ? 'rose' : 'fell'} {Math.abs(item.change).toFixed(1)} points
              <span className="cinema-meta">{item.previousAverage.toFixed(1)} → {item.currentAverage.toFixed(1)} · {item.previousCount} vs {item.currentCount} rated titles</span>
            </li>)}</ul> : <p className="cinema-meta">There isn’t enough repeated genre evidence in both periods to show a reliable change yet.</p>}
          </section>
        </> : <p>No ratings or dated, confirmed viewing events are recorded for {data.replay.label}.</p>}
      </Panel></div>
      {discovery && <Panel title="Discovery outcomes · 90 days">
        <p>These measures use visible recommendation impressions and later saved ratings. Opening a title is curiosity, not a success signal.</p>
        <Metrics items={[
          ['Visible recommendations', discovery.impressions], ['Opened titles', discovery.opened],
          ['Later high-rated', discovery.successful], ['Repeat exposures', discovery.repeated],
        ]} />
      </Panel>}
    </>}
  </main>;
}

const summaries = revisionCache(async (profile, range: RatingTimelineRange,
  window: ReturnType<typeof replayWindow>) => {
  const [snapshot, viewingEvents] = await Promise.all([
    tasteSnapshot(profile),
    getDatabase()?.select({ kind: interactionEvents.kind, occurredAt: interactionEvents.occurredAt })
      .from(interactionEvents).where(and(
        eq(interactionEvents.profileId, profile), effectiveEvent, inArray(interactionEvents.kind, [...viewingKinds]),
        gte(interactionEvents.occurredAt, window.previousStart), lt(interactionEvents.occurredAt, window.end),
      )).orderBy(asc(interactionEvents.occurredAt)) ?? Promise.resolve([]),
  ]);
  const history = snapshot.history;
  const communityComparisons = comparePersonalCommunityRatings(history.map(item => ({
    mediaId: item.id, kind: item.kind, personalRating: item.state.rating, observations: item.communityRatings,
  })));
  const watched = history.filter(item => item.state.watchCount > 0);
  const rated = history.filter(item => isValidPersonalRating(item.state.rating));
  const averageRating = rated.length
    ? (rated.reduce((total, item) => total + (item.state.rating ?? 0), 0) / rated.length).toFixed(2)
    : '—';
  const ratedByMonth = ratingTimeline(history.map(item => ({
    rating: item.state.rating,
    ratedAt: item.state.ratedAt,
    genres: item.genres ?? [],
  })), range);
  const eventTotal = watched.reduce((n, item) => n + item.state.watchCount, 0);
  const rewatches = watched.reduce((n, item) => n + item.state.rewatchCount, 0);
  const high = rated.filter(item => isHighRated(item.state.rating));
  const hero = high.find(item => item.kind === 'movie') ?? high[0] ?? rated[0];
  const replayViewings: ReplayViewing[] = viewingEvents.filter(event =>
    event.kind === 'watch_completed' || event.kind === 'rewatch_completed')
    .map(event => ({ kind: event.kind as ReplayViewing['kind'], occurredAt: event.occurredAt }));
  const replay = summarizeReplay(window, history.map(item => ({
    rating: item.state.rating, ratedAt: item.state.ratedAt, genres: item.genres ?? [],
  })), replayViewings);
  const languageNames = new Intl.DisplayNames('en', { type: 'language', fallback: 'code' });
  const metrics: [string, string | number][] = [['Rated titles', rated.length], ['Average rating', averageRating],
     ['High-rated titles', high.length], ['Confirmed viewings', eventTotal], ['Rewatches', rewatches]];
  return {
    heroId: hero?.id ?? null,
    metrics, communityComparisons, distribution: ratingDistribution(rated.map(item => ({
      rating: item.state.rating, ratedAt: item.state.ratedAt, genres: item.genres ?? [],
    }))),
    monthly: ratedByMonth,
    replay,
     types: tally(rated.map(item => item.kind === 'movie' ? 'Movies' : 'TV Series')),
    genres: tally(rated.flatMap(item => item.genres ?? [])),
     eras: tally(rated.flatMap(item => item.releaseYear ? [`${Math.floor(item.releaseYear / 10) * 10}s`] : []))
       .sort(([left], [right]) => Number.parseInt(left, 10) - Number.parseInt(right, 10)),
    directors: tally(high.flatMap(item => item.directors ?? [])),
    languages: tally(rated.flatMap(item => item.language && /^[a-z]{2,3}$/i.test(item.language)
      ? [languageNames.of(item.language) ?? item.language] : [])),
    runtime: tally(rated.flatMap(item => item.runtimeMinutes ? [item.runtimeMinutes < 60 ? 'Under an hour' : item.runtimeMinutes < 120 ? '1–2 hours' : '2 hours or more'] : [])),
  };
});

function Histogram({ items }: { items: [string, number][] }) {
  const peak = Math.max(1, ...items.map(([, value]) => value));
  return <ul className="rating-histogram">{items.map(([label, count]) => <li key={label} aria-label={`${label}: ${count}`} title={`${label}: ${count}`}>
    <span>{count}</span><span className="rating-bar-track"><span className="rating-bar-fill"
      style={{ height: `${count / peak * 100}%` }} /></span><small>{label}</small>
  </li>)}</ul>;
}

function RatingTimeline({ items }: { items: Array<{ month: string; count: number; average: number | null }> }) {
  if (!items.length) return <p>No dated ratings in this range.</p>;
  const peak = Math.max(1, ...items.map(item => item.count));
  const step = items.length > 48 ? 12 : items.length > 24 ? 3 : 1;
  return <div className="rating-timeline">
    <ol className="rating-timeline-bars" aria-label="Monthly rating activity">
      {items.map((item, index) => {
        const [year, month] = item.month.split('-').map(Number);
        const monthName = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' })
          .format(new Date(Date.UTC(year, month - 1, 1)));
        const average = item.average === null ? 'average unavailable' : `average rating ${item.average.toFixed(1)} out of 10`;
        const description = `${monthName} ${year}: ${item.count} ${item.count === 1 ? 'rating' : 'ratings'}, ${average}.`;
        const showTick = index % step === 0 || index === items.length - 1;
        return <li key={item.month} title={description} aria-label={description}>
          <strong>{item.count}</strong>
          <span className="rating-bar-track"><span className="rating-bar-fill"
            style={{ height: `${item.count ? Math.max(4, item.count / peak * 100) : 0}%` }} /></span>
          <small aria-hidden="true">{showTick ? `${monthName}’${String(year).slice(-2)}` : ''}</small>
        </li>;
      })}
    </ol>
    <p className="cinema-meta">Bars show rating count. Hover or focus a month for its count and average.</p>
  </div>;
}
