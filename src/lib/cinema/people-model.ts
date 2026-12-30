export type PersonCreditEvidence = {
  id?: string | number | null;
  name: string;
  role: 'actor' | 'director';
  portraitUrl?: string | null;
  mediaId: string;
  mediaTitle: string;
  rating: number | null;
  favorite?: boolean;
  liked?: boolean;
  notInterested?: boolean;
  groupId?: string | null;
};

export type PersonalPerson = {
  id: string | null;
  name: string;
  role: 'actor' | 'director';
  portraitUrl: string | null;
  positiveSupport: number;
  negativeSupport: number;
  independentSupport: number;
  confidence: number;
  affinity: number;
  supportingTitleIds: string[];
  supportingTitles: string[];
  conflictingTitleIds: string[];
  inferredPreference: boolean;
};

type PersonGroup = {
  key: string;
  entries: PersonCreditEvidence[];
};

const placeholders = new Set(['', 'n/a', 'na', 'unknown', 'not available', 'undefined', 'null']);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function rankPersonalPeople(
  evidence: readonly PersonCreditEvidence[],
  baseline: number | null,
): PersonalPerson[] {
  const grouped = new Map<string, { first: PersonCreditEvidence; works: Map<string, PersonGroup> }>();
  const seenCredits = new Set<string>();

  for (const credit of evidence) {
    const name = credit.name.trim().replace(/\s+/g, ' ');
    if (placeholders.has(name.toLocaleLowerCase('en-US')) || !name) continue;
    if (credit.rating !== null && (!Number.isFinite(credit.rating) || credit.rating < 1 || credit.rating > 10)) continue;
    const personId = credit.id === undefined || credit.id === null ? null : String(credit.id);
    const key = `${credit.role}:${personId ? `id:${personId}` : `name:${name.toLocaleLowerCase('en-US')}`}`;
    const creditKey = `${key}:${credit.mediaId}`;
    if (seenCredits.has(creditKey)) continue;
    seenCredits.add(creditKey);

    const person = grouped.get(key) ?? { first: { ...credit, name }, works: new Map<string, PersonGroup>() };
    const groupId = credit.groupId || `title:${credit.mediaId}`;
    const work = person.works.get(groupId) ?? { key: groupId, entries: [] };
    work.entries.push({ ...credit, id: personId, name });
    person.works.set(groupId, work);
    grouped.set(key, person);
  }

  return [...grouped.values()].flatMap(({ first, works }): PersonalPerson[] => {
    const independent = [...works.values()].map(work => {
      const rated = work.entries.filter(entry => entry.rating !== null);
      const average = rated.length
        ? rated.reduce((sum, entry) => sum + entry.rating!, 0) / rated.length
        : null;
      return {
        work,
        weight: 1 / Math.sqrt(work.entries.length),
        average,
        positive: (average !== null && isHighRated(average)) || work.entries.some(entry => entry.favorite || entry.liked),
        negative: (average !== null && average <= 4) || work.entries.some(entry => entry.notInterested),
      };
    });
    const positive = independent.filter(item => item.positive);
    const negative = independent.filter(item => item.negative);
    if (!positive.length) return [];
    const positiveSupport = positive.reduce((sum, item) => sum + item.weight, 0);
    const negativeSupport = negative.reduce((sum, item) => sum + item.weight, 0);
    const positiveRated = positive.filter(item => item.average !== null);
    const ratedSupport = positiveRated.reduce((sum, item) => sum + item.weight, 0);
    const average = ratedSupport
      ? positiveRated.reduce((sum, item) => sum + item.average! * item.weight, 0) / ratedSupport
      : baseline ?? 5;
    const adjusted = baseline === null
      ? average
      : (average * ratedSupport + baseline * 3) / (ratedSupport + 3);
    const relative = baseline === null ? 0 : clamp((adjusted - baseline) / 3, -1, 1);
    const confidence = clamp(positiveSupport / (positiveSupport + 3) * Math.min(1, positive.length / 3), 0, 1);
    const conflictShare = positiveSupport + negativeSupport
      ? negativeSupport / (positiveSupport + negativeSupport)
      : 0;
    const supportSignal = clamp(Math.log1p(positiveSupport) / Math.log(4), 0, 1);
    const affinity = clamp(
      0.65 * supportSignal + 0.35 * Math.max(0, relative) - 0.45 * conflictShare,
      0,
      1,
    );
    const representative = (items: typeof positive) => items
      .slice()
      .sort((left, right) => (right.average ?? 0) - (left.average ?? 0) ||
        left.work.key.localeCompare(right.work.key))
      .map(item => item.work.entries.slice().sort((left, right) =>
        (right.rating ?? 0) - (left.rating ?? 0) || left.mediaTitle.localeCompare(right.mediaTitle))[0])
      .filter((entry): entry is PersonCreditEvidence => Boolean(entry))
      .slice(0, 4);
    const supporting = representative(positive);
    const conflicting = representative(negative);
    const independentSupport = positive.length;
    const portraitUrl = first.portraitUrl ||
      [...works.values()].flatMap(work => work.entries).find(credit => credit.portraitUrl)?.portraitUrl ||
      null;
    return [{
      id: first.id === undefined || first.id === null ? null : String(first.id),
      name: first.name,
      role: first.role,
      portraitUrl,
      positiveSupport: positive.length,
      negativeSupport: negative.length,
      independentSupport,
      confidence: Math.round(confidence * 1000) / 1000,
      affinity: Math.round(affinity * 1000) / 1000,
      supportingTitleIds: supporting.map(item => item.mediaId),
      supportingTitles: supporting.map(item => item.mediaTitle),
      conflictingTitleIds: conflicting.map(item => item.mediaId),
      inferredPreference: independentSupport >= 2 && negative.length < independentSupport,
    }];
  }).sort((left, right) =>
    right.affinity - left.affinity || right.independentSupport - left.independentSupport ||
    right.positiveSupport - left.positiveSupport || left.name.localeCompare(right.name));
}
import { isHighRated } from './rating-rules';
