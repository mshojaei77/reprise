import Link from 'next/link';
import { SafeImage } from '@/components/cinema/safe-image';
import { artwork } from '@/lib/cinema/catalog';
import { personalizedMixesForProfile } from '@/lib/cinema/smart-watchlists';

export async function MixCovers({ profile, limit = 3, includeArchived = false }: { profile: string; limit?: number; includeArchived?: boolean }) {
  if (!profile) return <p>Sign in to build Cinema Mixes from your taste profile.</p>;
  const mixes = (await personalizedMixesForProfile(profile, includeArchived))
    .filter(mix => Boolean(mix.archived) === includeArchived).slice(0, limit);
  if (!mixes.length) return <section><div className="section-head"><h2>Cinema Mixes</h2></div>
    <p>{includeArchived ? 'No archived mixes.' : 'Story mixes appear after Watchify finds recurring interests across your rated titles.'}</p></section>;
  return <section><div className="section-head"><h2>{includeArchived ? 'Archived Cinema Mixes' : 'Cinema Mixes'}</h2>
    <Link href={includeArchived ? '/discover?view=mixes' : '/discover?view=mixes&archived=1'}>{includeArchived ? 'Active mixes' : 'Archived mixes'}</Link></div>
    <div className="mix-covers">{await Promise.all(mixes.map(async mix => {
      const title = mix.coverTitle;
      const backdrop = title ? await artwork(title.id, true) ?? title.backdropUrl : null;
      const source = backdrop ?? (title ? await artwork(title.id) ?? title.posterUrl : null);
      return <Link key={mix.id} href={`/library/collections/${mix.id}`} aria-label={`Open ${mix.name}`} title={mix.name}>
        {source && <SafeImage src={source} alt="" fill sizes="(max-width: 700px) 65vw, 26vw"
          assetType={backdrop ? 'backdrop' : 'poster'} mediaId={title?.id} />}
        <strong>{mix.name}</strong></Link>;
    }))}</div>
  </section>;
}
