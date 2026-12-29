import Link from 'next/link';
import type { PersonalPerson } from '@/lib/cinema/people-model';
import { SafeImage } from './safe-image';

export function PeopleRail({ title, role, people, compact = false }: {
  title: string;
  role: 'actor' | 'director';
  people: readonly PersonalPerson[];
  compact?: boolean;
}) {
  if (!people.length) return null;
  return <section className={`people-rail${compact ? ' compact-people-rail' : ''}`}>
    <div className="section-head"><h3>{title}</h3></div>
    <div className="people-cards">
      {people.slice(0, compact ? 3 : 4).map(person => {
        const href = `/discover?${role}=${encodeURIComponent(person.name)}`;
        const initials = person.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toLocaleUpperCase('en-US');
        return <Link className="person-card" href={href} prefetch={false} key={person.id ?? person.name}
          data-person-id={person.id ?? undefined} title={`Discover titles with ${person.name}`}>
          <span className="person-portrait" aria-hidden="true">
            {person.portraitUrl
              ? <SafeImage alt="" src={person.portraitUrl} assetType="portrait" queuePriority={1} fallbackSrc="/images/person-fallback.svg"
                fill unoptimized sizes="48px" loading="lazy" />
              : <span>{initials}</span>}
          </span>
          <span className="person-copy"><strong>{person.name}</strong>
            <small>{person.supportingTitleIds.length} rated {person.supportingTitleIds.length === 1 ? 'title' : 'titles'}</small>
          </span>
        </Link>;
      })}
    </div>
  </section>;
}
