import Link from 'next/link';
import { ActionForm } from '@/components/cinema/forms';
import { Panel } from '@/components/cinema/ui';
import { setCreatorFollow } from '@/lib/cinema/actions';
import { creatorIsFollowed, type CreatorRole } from '@/lib/cinema/creators';
import type { Title } from '@/lib/cinema/catalog';

type Credit = { id?: string | number; name: string; job?: string; character?: string };
type Follow = { role: CreatorRole; nameKey: string };

function records(value: unknown): Credit[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const record = item as Record<string, unknown>;
    if (typeof record.name !== 'string' || !record.name.trim()) return [];
    return [{
      id: typeof record.id === 'number' || typeof record.id === 'string' ? record.id : undefined,
      name: record.name.trim(),
      job: typeof record.job === 'string' ? record.job : undefined,
      character: typeof record.character === 'string' ? record.character : undefined,
    }];
  });
}

function object(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function FollowAction({ name, role, follows, canFollow }: { name: string; role: CreatorRole; follows: readonly Follow[]; canFollow: boolean }) {
  const following = creatorIsFollowed(follows, role, name);
  if (!canFollow) return <Link className="cinema-meta" href="/profile">Sign in to follow</Link>;
  return <ActionForm action={setCreatorFollow} label={following ? 'Unfollow' : 'Follow'} inline>
    <input type="hidden" name="operation" value={following ? 'unfollow' : 'follow'} />
    <input type="hidden" name="role" value={role} /><input type="hidden" name="name" value={name} />
  </ActionForm>;
}

function CreatorNode({ name, role, follows, canFollow }: { name: string; role: CreatorRole; follows: readonly Follow[]; canFollow: boolean }) {
  const href = `/discover?view=radio&seedType=${role}&seed=${encodeURIComponent(name)}`;
  return <div className="filmdna-node">
    <span className="cinema-meta">{role}</span><Link href={href}>{name}</Link>
    <FollowAction name={name} role={role} follows={follows} canFollow={canFollow} />
  </div>;
}

export function FilmDNA({ title, payload, follows, awards, canFollow }: {
  title: Title;
  payload: Record<string, unknown> | null;
  follows: readonly Follow[];
  awards: string | null;
  canFollow: boolean;
}) {
  const metadata = payload ?? {};
  const cast = records(metadata.castCredits);
  const crew = records(metadata.crewCredits);
  const writers = crew.filter(credit => /writer|screenplay|story/i.test(credit.job ?? '')).slice(0, 5);
  const directors = [...new Set([...(title.directors ?? []), ...crew.filter(credit => /director/i.test(credit.job ?? '')).map(credit => credit.name)])].slice(0, 3);
  const actors = [...new Set([...(title.actors ?? []), ...cast.slice(0, 10).map(credit => credit.name)])].slice(0, 10);
  const companies = records(metadata.productionCompanies).slice(0, 5);
  const collection = object(metadata.collection);
  const collectionId = collection && (typeof collection.id === 'string' || typeof collection.id === 'number') ? String(collection.id) : null;
  const collectionName = collection && typeof collection.name === 'string' ? collection.name : null;
  const cinematographers = crew.filter(credit => /cinematography|director of photography/i.test(credit.job ?? '')).slice(0, 3);
  const composers = crew.filter(credit => /composer|original music/i.test(credit.job ?? '')).slice(0, 3);
  const hasCredits = directors.length || actors.length || writers.length || companies.length || collectionName;

  return <>
    <Panel title="FilmDNA">
      <p className="cinema-meta">Verified credits and production relationships from cached provider metadata. Catalog story themes are shown separately from production facts.</p>
    {hasCredits ? <><div className="filmdna-core">{title.title}</div><div className="filmdna-network">
        {collectionName && <div className="filmdna-node filmdna-universe">
          <span className="cinema-meta">Collection / universe</span>
          {collectionId ? <Link href={`/discover?collection=${encodeURIComponent(collectionId)}`}>{collectionName}</Link> : <strong>{collectionName}</strong>}
          <Link className="cinema-meta" href={`/discover?view=radio&seedType=collection&seed=${encodeURIComponent(collectionName)}`}>Start Cinema Radio</Link>
        </div>}
        {directors.map(name => <CreatorNode key={`director:${name}`} name={name} role="director" follows={follows} canFollow={canFollow} />)}
        {writers.map(credit => <CreatorNode key={`writer:${credit.id ?? credit.name}`} name={credit.name} role="writer" follows={follows} canFollow={canFollow} />)}
        {actors.map(name => <CreatorNode key={`actor:${name}`} name={name} role="actor" follows={follows} canFollow={canFollow} />)}
        {companies.map(company => <CreatorNode key={`studio:${company.id ?? company.name}`} name={company.name} role="studio" follows={follows} canFollow={canFollow} />)}
      </div></> : <p>No verified creative relationships are cached for this title yet.</p>}
      {title.themes?.length ? <details className="cinema-panel">
        <summary>Catalog story links</summary><p>{title.themes.map((theme, index) => <span key={theme}>
          {index > 0 && ' · '}<Link href={`/discover?view=radio&seedType=theme&seed=${encodeURIComponent(theme)}`}>{theme}</Link>
        </span>)}</p>
        <p className="cinema-meta">These links describe story metadata; they are not production credits.</p>
      </details> : null}
    </Panel>
    <details className="cinema-panel" id="behind-the-film">
      <summary>Behind the Film</summary>
      <p>Production information is limited to verified provider credits cached for this title. No plot details are added here.</p>
      {cinematographers.length > 0 && <p>Cinematography: {cinematographers.map(item => item.name).join(' · ')}</p>}
      {composers.length > 0 && <p>Music: {composers.map(item => item.name).join(' · ')}</p>}
      {companies.length > 0 && <p>Production: {companies.map(item => item.name).join(' · ')}</p>}
      {awards && <p>Awards summary from OMDb: {awards}</p>}
      {!cinematographers.length && !composers.length && !companies.length && !awards && <p>No verified production context is cached for this title.</p>}
    </details>
  </>;
}
