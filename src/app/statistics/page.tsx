import Link from 'next/link';
import { Bars, Empty, Metrics, Panel } from '@/components/cinema/ui';
import { activeProfile } from '@/lib/local-session';
import { tally } from '@/lib/cinema/personal';
import { revisionCache, tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { param, type Params } from '@/lib/cinema/catalog';
import { ratingDistribution, ratingTimeline, type RatingTimelineRange } from '@/lib/cinema/rating-analysis';

export default async function Statistics({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const candidate = param(params, 'range');
  const range: RatingTimelineRange = candidate === '12m' || candidate === '24m' ? candidate : 'all';
  const profile = await activeProfile();
  const data = profile ? await summaries(profile, `statistics-v3:${range}`, range) : null;
  return <main className="cinema-page">
    <header className="page-heading"><h1>Statistics</h1><p>Your ratings and viewing activity.</p></header>
    {!data ? <Empty><Link className="cinema-text-link" href="/profile">Sign in to see your statistics</Link></Empty> : <>
      <Panel title="At a glance"><Metrics items={data.metrics} /></Panel>
      <div className="analytics-grid">
        <Panel title="Rating distribution"><Histogram items={data.distribution} /></Panel>
        <Panel title="Movies and TV rated"><Bars items={data.types} /></Panel>
        <Panel title="Rating activity">
          <nav className="timeline-range" aria-label="Rating activity date range">
            {([['12m', '12 months'], ['24m', '24 months'], ['all', 'All time']] as const).map(([key, label]) =>
              <Link key={key} href={key === 'all' ? '/statistics' : `/statistics?range=${key}`}
                aria-current={range === key ? 'page' : undefined}>{label}</Link>)}
          </nav>
          <RatingTimeline items={data.monthly} />
        </Panel>
        <Panel title="Genres you’ve rated"><Bars items={data.genres} /></Panel>
        <Panel title="Release eras"><Bars items={data.eras} /></Panel>
        <Panel title="Directors in your highest ratings"><Bars items={data.directors} /></Panel>
        <Panel title="Original languages"><Bars items={data.languages} /></Panel>
        <Panel title="Running times"><Bars items={data.runtime} /></Panel>
      </div>
    </>}
  </main>;
}

const summaries = revisionCache(async (profile, range: RatingTimelineRange) => {
  const { history } = await tasteSnapshot(profile);
  const watched = history.filter(item => item.state.watchCount > 0);
  const rated = history.filter(item => item.state.rating !== null);
  const averageRating = rated.length
    ? (rated.reduce((total, item) => total + (item.state.rating ?? 0), 0) / rated.length).toFixed(2)
    : '—';
  const ratedByMonth = ratingTimeline(history.map(item => ({
    rating: item.state.rating,
    ratedAt: item.state.ratedAt,
    genres: item.genres ?? [],
  })), range);
  const events = watched.reduce((n, item) => n + item.state.watchCount, 0);
  const rewatches = watched.reduce((n, item) => n + item.state.rewatchCount, 0);
  const high = rated.filter(item => (item.state.rating ?? 0) >= 8);
  const languageNames = new Intl.DisplayNames('en', { type: 'language', fallback: 'code' });
  const metrics: [string, string | number][] = [['Rated titles', rated.length], ['Average rating', averageRating],
    ['Rated 8–10', high.length], ['Confirmed viewings', events], ['Rewatches', rewatches]];
  return {
    metrics, distribution: ratingDistribution(rated.map(item => ({
      rating: item.state.rating, ratedAt: item.state.ratedAt, genres: item.genres ?? [],
    }))),
    monthly: ratedByMonth,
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
