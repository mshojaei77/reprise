import Link from 'next/link';
import { SafeImage } from './safe-image';
import { artwork, titlesById, type Title } from '@/lib/cinema/catalog';
import { personalTopTenForProfile } from '@/lib/cinema/personal';

export async function PersonalTopTen({ profile, items }: { profile: string; items: Array<{ title: Title; rating: number | null }> }) {
  const saved = await personalTopTenForProfile(profile);
  const savedTitles = saved.length ? await titlesById(saved.map(item => item.mediaId)) : new Map<string, Title>();
  const source = saved.length ? saved.flatMap(item => {
    const title = savedTitles.get(item.mediaId);
    return title ? [{ title, rating: item.rating }] : [];
  }) : items;
  if (!source.length) return null;
  const ranked = await Promise.all(source.slice(0, 10).map(async item => ({
    ...item, image: await artwork(item.title.id) ?? item.title.posterUrl ?? null,
  })));
  return <section className="top-ten-section">
    <div className="section-head"><div><h2>Your Top 10</h2>
      <p>{saved.length ? 'Your chosen order for the titles that define your cinema.' : 'Suggested from saved ratings. You can choose and reorder the titles yourself.'}</p></div>
      <Link href="/library?view=top10">Edit Top 10</Link></div>
    <ol className="top-ten-list">{ranked.map((item, index) => <li key={item.title.id}>
      <span className="top-ten-rank" aria-hidden="true">{index + 1}</span>
      <Link href={`/catalog/${item.title.id}`} aria-label={`${item.title.title}, suggested rank ${index + 1}, rated ${item.rating ?? 'unrated'}`}>
        {item.image && <SafeImage alt="" src={item.image} mediaId={item.title.id} assetType="poster"
          fill unoptimized sizes="84px" loading="lazy" />}
      </Link>
    </li>)}</ol>
  </section>;
}
