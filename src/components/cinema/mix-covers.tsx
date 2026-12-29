import Link from 'next/link';
import { SafeImage } from '@/components/cinema/safe-image';
import { titlesById } from '@/lib/cinema/catalog';
import { tasteSnapshot } from '@/lib/cinema/profile-snapshot';

export async function MixCovers({ profile }: { profile: string }) {
  if (!profile) return <p>Sign in to build Cinema Mixes from your taste profile.</p>;
  const { storyInterests } = await tasteSnapshot(profile);
  const mixes = storyInterests.filter(item => item.independentSupport >= 2).slice(0, 3);
  const titles = await titlesById(mixes.map(item => item.representativeMediaId));
  return <section><div className="section-head"><h2>Cinema Mixes</h2><Link href="/discover?view=mixes">Explore mixes</Link></div>
    <div className="mix-covers">{mixes.map(item => {
      const title = titles.get(item.representativeMediaId);
      const source = title?.backdropUrl ?? title?.posterUrl ?? item.representativeArtwork;
      return <Link key={item.canonicalThemeId} href={'/discover?view=mixes&theme=' + encodeURIComponent(item.canonicalThemeId)}>
        {source && <SafeImage src={source} alt="" fill sizes="(max-width: 700px) 65vw, 26vw"
          assetType={title?.backdropUrl ? 'backdrop' : 'poster'} mediaId={title?.id} />}
        <strong>{item.displayLabel}</strong></Link>;
    })}</div>
  </section>;
}
