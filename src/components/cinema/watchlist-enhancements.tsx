import { MediaCard } from '@/components/cinema/ui';
import { personalMatches } from '@/lib/cinema/discovery';
import { titlesById } from '@/lib/cinema/catalog';

export async function WatchlistEnhancements({ profile }: { profile: string }) {
  const matches = await personalMatches(profile, 60);
  const titles = await titlesById(matches.map(match => match.id));
  const suggestions = matches.flatMap(match => {
    const title = titles.get(match.id);
    return title ? [{ title, description: match.short_reason, reason: match.explanation,
      recommendationSource: 'watchlist_enhancement' }] : [];
  }).slice(0, 6);
  return <section className="watchlist-enhancements">
    <p>These are separate suggestions from your production recommendations. They do not enter your Watchlist unless you save one.</p>
    {suggestions.length ? <div className="cinema-grid">{suggestions.map((item, position) => <MediaCard key={item.title.id} {...item}
      context="discovery" exposureSurface="watchlist_enhance" position={position} eager={position < 3} />)}</div>
      : <p className="cinema-meta">No complementary titles are available right now.</p>}
  </section>;
}
