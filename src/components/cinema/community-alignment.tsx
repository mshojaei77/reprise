import type { CommunityComparison } from '@/lib/cinema/community-relative';
import { Panel } from './ui';

const providerName: Record<string, string> = { tmdb: 'TMDB', imdb: 'IMDb', trakt: 'Trakt' };
const formatName: Record<string, string> = { movie: 'Movies', series: 'TV series' };

export function CommunityAlignment({ comparisons }: { comparisons: CommunityComparison[] }) {
  return <Panel title="Your ratings beside community scores">
    {comparisons.length ? <>
      <p>Each row compares Watchify and provider ratings for the same titles. It does not infer a demographic match.</p>
      <p className="cinema-meta">Community scores are shown for context and do not change recommendations yet.</p>
      <div className="community-alignment-list">{comparisons.map(item => <article key={`${item.source}:${item.mediaFormat}`}>
        <h3>{providerName[item.source] ?? item.source} · {formatName[item.mediaFormat] ?? item.mediaFormat}</h3>
        <p>{item.matchedTitleCount} matched title{item.matchedTitleCount === 1 ? '' : 's'}</p>
        <p>Your average {item.averagePersonalRating.toFixed(1)} · community average {item.averageCommunityRating.toFixed(1)}</p>
        <p className="cinema-meta">Median gap {item.medianRawDifference > 0 ? '+' : ''}{item.medianRawDifference.toFixed(1)} ·
          {' '}{item.aboveCommunityCount} above · {item.belowCommunityCount} below</p>
      </article>)}</div>
    </> : <p className="cinema-meta">Community scores do not yet overlap enough of your rated titles for a useful comparison.</p>}
  </Panel>;
}
