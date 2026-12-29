import { describe, expect, it } from 'vitest';
import { filterSessionCandidates, type SessionCandidate } from './session-intent';

const candidate = (id: string, values: Partial<SessionCandidate['title']> = {}, redundancy = 0.5) => ({
  title: { kind: 'movie', sourceType: null, language: 'en', genres: ['Adventure'], themes: [], moods: [], runtimeMinutes: 100, ...values },
  redundancy,
  rerank_score: 1 - redundancy,
  id,
} satisfies SessionCandidate & { id: string });

describe('contextual session intent', () => {
  it('filters candidates by available time and format without changing the saved profile', () => {
    const result = filterSessionCandidates([
      candidate('short'), candidate('long', { runtimeMinutes: 140 }), candidate('series', { kind: 'series' }),
    ], { kind: 'movie', mood: '', minutes: 120, exploration: 'familiar' });
    expect(result.map(item => item.id)).toEqual(['short']);
  });

  it('matches a typed mood against real catalog mood, theme, or genre tags', () => {
    const result = filterSessionCandidates([
      candidate('mystery', { themes: ['Mystery'] }), candidate('adventure'),
    ], { kind: '', mood: 'mystery', minutes: null, exploration: 'familiar' });
    expect(result.map(item => item.id)).toEqual(['mystery']);
  });

  it('makes adventurous choices by lowering redundancy while retaining rank as a tie-breaker', () => {
    const result = filterSessionCandidates([
      candidate('familiar', {}, 0.9), candidate('new', {}, 0.1),
    ], { kind: '', mood: '', minutes: null, exploration: 'more' });
    expect(result.map(item => item.id)).toEqual(['new', 'familiar']);
  });
});
