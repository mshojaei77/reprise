import { describe, expect, it } from 'vitest';
import {
  buildTasteProfile,
  selectCandidateMedia,
  scoreSeedSimilarity,
  scoreTasteProfile,
  type MediaFeatures,
} from './similarity';

const seed: MediaFeatures = {
  id: 'seed',
  mediaType: 'movie',
  title: 'Seed',
  genres: [{ id: '1', name: 'Drama' }, { id: '2', name: 'Mystery' }],
  people: [
    { id: '10', name: 'A. Actor', role: 'cast' },
    { id: '10', name: 'A. Actor', role: 'director' },
    { id: '20', name: 'B. Director', role: 'director' },
  ],
  releaseYear: 2010,
};

describe('scoreSeedSimilarity', () => {
  it('preserves the legacy signal weights and normalizes to zero through one', () => {
    const result = scoreSeedSimilarity(seed, {
      id: 'candidate',
      mediaType: 'movie',
      title: 'Candidate',
      genres: [{ id: '1', name: 'Drama' }, { id: '2', name: 'Mystery' }],
      people: [{ id: '10', name: 'A. Actor' }, { id: '10', name: 'A. Actor' }],
      releaseYear: 2010,
      voteCount: 1_000,
    });

    expect(result.rawScore).toBe(225);
    expect(result.score).toBe(0.75);
    expect(result.reasons).toContain('All seed genres match');
    expect(result.contributions.people).toBe(30);
  });

  it('does not double-count duplicate people, genres, or network ids', () => {
    const result = scoreSeedSimilarity(
      {
        id: 'tv-seed',
        mediaType: 'tv',
        genres: [{ id: 'g' }, { id: 'g' }],
        people: [{ id: 'p' }, { id: 'p' }],
        networkIds: ['n', 'n'],
        runtimeMinutes: 45,
      },
      {
        id: 'tv-candidate',
        mediaType: 'tv',
        genres: [{ id: 'g' }, { id: 'g' }],
        people: [{ id: 'p' }, { id: 'p' }],
        networkIds: ['n', 'n'],
        runtimeMinutes: 45,
      },
    );

    expect(result.contributions.people).toBe(30);
    expect(result.contributions.genres).toBe(20);
    expect(result.contributions.network).toBe(50);
    expect(result.contributions.runtime).toBe(20);
    expect(Number.isFinite(result.score)).toBe(true);
  });

  it('handles missing metadata without inventing year, network, or runtime matches', () => {
    const result = scoreSeedSimilarity(
      { id: 'seed', mediaType: 'movie' },
      { id: 'candidate', mediaType: 'movie' },
    );

    expect(result.rawScore).toBe(0);
    expect(result.score).toBe(0);
    expect(result.reasons).toEqual([]);
    expect(Number.isFinite(result.score)).toBe(true);
  });
});

describe('selectCandidateMedia', () => {
  it('deduplicates, excludes the seed, and returns the strongest candidates first', () => {
    const selected = selectCandidateMedia(
      [
        { id: 1, popularity: 2 },
        { id: 2, popularity: 10 },
        { id: 1, popularity: 12 },
        { id: 3, popularity: 7 },
      ],
      3,
      2,
    );

    expect(selected.map((candidate) => candidate.id)).toEqual([1, 2]);
    expect(selected[0].popularity).toBe(12);
  });
});

describe('taste profiles', () => {
  it('aggregates positive and negative preference examples separately', () => {
    const profile = buildTasteProfile([
      {
        media: {
          id: 'liked',
          mediaType: 'movie',
          genres: [{ id: 'drama', name: 'Drama' }],
          people: [{ id: 'a', name: 'A. Actor' }],
          keywords: [{ id: 'quiet', name: 'quiet character study' }],
        },
        sentiment: 'positive',
        strength: 1,
      },
      {
        media: {
          id: 'disliked',
          mediaType: 'movie',
          genres: [{ id: 'horror', name: 'Horror' }],
          people: [{ id: 'b', name: 'B. Actor' }],
        },
        sentiment: 'negative',
        strength: 0.75,
      },
    ]);

    const likedCandidate = scoreTasteProfile(profile, {
      id: 'candidate-a',
      mediaType: 'movie',
      genres: [{ id: 'drama', name: 'Drama' }],
      people: [{ id: 'a', name: 'A. Actor' }],
      keywords: [{ id: 'quiet', name: 'quiet character study' }],
    });
    const dislikedCandidate = scoreTasteProfile(profile, {
      id: 'candidate-b',
      mediaType: 'movie',
      genres: [{ id: 'horror', name: 'Horror' }],
      people: [{ id: 'b', name: 'B. Actor' }],
    });

    expect(likedCandidate.score).toBeGreaterThan(0.5);
    expect(dislikedCandidate.score).toBeLessThan(0.5);
    expect(likedCandidate.reasons.join(' ')).toContain('Drama');
    expect(dislikedCandidate.reasons.join(' ')).toContain('Horror');
  });
});
