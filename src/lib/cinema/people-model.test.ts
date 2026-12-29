import { describe, expect, it } from 'vitest';
import { rankPersonalPeople, type PersonCreditEvidence } from './people-model';

function credit(
  name: string,
  mediaId: string,
  rating: number,
  extra: Partial<PersonCreditEvidence> = {},
): PersonCreditEvidence {
  return {
    id: name === 'No Canonical ID' ? null : name.toLocaleLowerCase().replaceAll(' ', '-'),
    name,
    role: 'actor',
    mediaId,
    mediaTitle: mediaId,
    rating,
    ...extra,
  };
}

describe('personal creator affinities', () => {
  it('prefers evidence across independent well-rated works and keeps negative evidence', () => {
    const ranked = rankPersonalPeople([
      credit('Consistent Actor', 'story-a', 10),
      credit('Consistent Actor', 'story-b', 9),
      credit('Consistent Actor', 'story-c', 2),
      credit('One-film Actor', 'one-hit', 10),
      credit('One-film Actor', 'low-1', 2),
      credit('One-film Actor', 'low-2', 2),
      credit('Often-seen Actor', 'ordinary-a', 5),
      credit('Often-seen Actor', 'ordinary-b', 6),
      credit('Often-seen Actor', 'ordinary-c', 4),
    ], 7);

    expect(ranked[0]).toMatchObject({
      name: 'Consistent Actor',
      independentSupport: 2,
      negativeSupport: 1,
      inferredPreference: true,
    });
    expect(ranked.find(person => person.name === 'One-film Actor')?.inferredPreference).toBe(false);
    expect(ranked.find(person => person.name === 'Often-seen Actor')).toBeUndefined();
  });

  it('reduces correlated franchise or episode evidence to one independent support', () => {
    const ranked = rankPersonalPeople([
      ...Array.from({ length: 8 }, (_, index) =>
        credit('Series Actor', `episode-${index}`, 10, { groupId: 'series:one' })),
      credit('Series Actor', 'independent-film', 9, { groupId: 'film:other' }),
    ], 8);

    expect(ranked[0].independentSupport).toBe(2);
    expect(ranked[0].supportingTitleIds).toHaveLength(2);
    expect(ranked[0].confidence).toBeLessThan(0.5);
  });

  it('preserves portrait and canonical ID when available and handles missing identity cleanly', () => {
    const ranked = rankPersonalPeople([
      credit('No Canonical ID', 'story-a', 9, { portraitUrl: null }),
      credit('No Canonical ID', 'story-b', 8, { portraitUrl: null }),
    ], 7);

    expect(ranked[0]).toMatchObject({ id: null, portraitUrl: null, inferredPreference: true });
  });

  it('uses a cached portrait from another supporting title when the first is absent', () => {
    const ranked = rankPersonalPeople([
      credit('Portrait Actor', 'story-a', 10, { portraitUrl: null }),
      credit('Portrait Actor', 'story-b', 9, { portraitUrl: 'https://example.test/portrait.jpg' }),
    ], 7);

    expect(ranked[0].portraitUrl).toBe('https://example.test/portrait.jpg');
  });
});
