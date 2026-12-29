import 'server-only';
import { collectionId, revisionCache, tasteSnapshot } from './profile-snapshot';
import { rankPersonalPeople, type PersonCreditEvidence } from './people-model';

type ProviderPerson = {
  id?: string | number;
  name: string;
  job?: string;
  profileUrl?: string | null;
};

function providerPeople(value: unknown): ProviderPerson[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(person => {
    if (!person || typeof person !== 'object') return [];
    const item = person as Record<string, unknown>;
    if (typeof item.name !== 'string' || !item.name.trim()) return [];
    return [{
      id: typeof item.id === 'number' || typeof item.id === 'string' ? item.id : undefined,
      name: item.name.trim(),
      job: typeof item.job === 'string' ? item.job : undefined,
      profileUrl: typeof item.profileUrl === 'string' ? item.profileUrl : null,
    }];
  });
}

const loadPeople = revisionCache(async profile => {
  const { history, taste } = await tasteSnapshot(profile);
  const credits: PersonCreditEvidence[] = history.flatMap(title => {
    const state = title.state;
    if (state.hidden || state.tasteExcluded || (state.rating === null && !state.favorite && !state.liked && !state.notInterested)) return [];
    const payload = title.providerPayload;
    const castCredits = providerPeople(payload?.castCredits);
    const crewCredits = providerPeople(payload?.crewCredits)
      .filter(person => person.job?.toLocaleLowerCase('en-US') === 'director');
    const group = title.parentSeriesId
      ? `series:${title.parentSeriesId}`
      : collectionId(payload) ?? (title.kind === 'series' ? `series:${title.id}` : null);
    const common = {
      mediaId: title.id,
      mediaTitle: title.title,
      rating: state.rating,
      favorite: state.favorite,
      liked: state.liked,
      notInterested: state.notInterested,
      groupId: group,
    };
    const actors = castCredits.length
      ? castCredits.map(person => ({ ...common, id: person.id, name: person.name, portraitUrl: person.profileUrl, role: 'actor' as const }))
      : (title.actors ?? []).map(name => ({ ...common, name, role: 'actor' as const }));
    const directorNames = crewCredits.length
      ? crewCredits.map(person => ({
        ...common,
        id: person.id,
        name: person.name,
        portraitUrl: person.profileUrl,
        role: 'director' as const,
      }))
      : title.kind === 'movie'
        ? (title.directors ?? []).map(name => ({ ...common, name, role: 'director' as const }))
        : [];
    return [...actors, ...directorNames];
  });
  return {
    actors: rankPersonalPeople(credits.filter(person => person.role === 'actor'), taste.baseline),
    directors: rankPersonalPeople(credits.filter(person => person.role === 'director'), taste.baseline),
  };
});

export function personalPeople(profile: string) {
  return loadPeople(profile, 'personal-people-v1');
}

export function displayPeople(people: readonly ReturnType<typeof rankPersonalPeople>[number][]) {
  const inferred = people.filter(person => person.inferredPreference);
  const label = people[0]?.role === 'director' ? 'Directors' : 'Actors';
  return {
    label: inferred.length ? `${label} you enjoy` : `${label} in your highest-rated titles`,
    items: (inferred.length ? inferred : people).slice(0, 4),
  };
}
