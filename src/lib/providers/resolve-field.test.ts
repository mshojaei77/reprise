import { describe, expect, it } from 'vitest';
import { artworkFallbackSources, rankProviderFieldObservations, resolveProviderField } from './resolve-field';

describe('provider field resolution', () => {
  it('keeps a valid TMDB value ahead of a fresher alternative', () => {
    const result = resolveProviderField('overview', [
      { provider: 'fanart', value: 'alternative', observedAt: '2026-12-29T11:00:00Z' },
      { provider: 'tmdb', value: 'preferred', observedAt: '2026-12-28T11:00:00Z' },
    ]);
    expect(result?.value).toBe('preferred');
    expect(result?.provider).toBe('tmdb');
  });

  it('fills a missing preferred field from the highest-priority eligible provider', () => {
    const result = resolveProviderField('poster', [
      { provider: 'omdb', value: 'omdb.jpg' },
      { provider: 'fanart', value: 'fanart.jpg' },
    ]);
    expect(result?.value).toBe('fanart.jpg');
  });

  it('does not use expired observations or providers blocked by policy', () => {
    const values = rankProviderFieldObservations('semanticTags', [
      { provider: 'mal', value: ['action'] },
      { provider: 'tmdb', value: ['drama'], expiresAt: '2026-12-29T11:00:00Z' },
    ], { now: Date.parse('2026-12-29T12:00:00Z') });
    expect(values).toEqual([]);
  });

  it('keeps an explicit user override authoritative', () => {
    const result = resolveProviderField('poster', [
      { provider: 'tmdb', value: 'tmdb.jpg' },
      { provider: 'fanart', value: 'fanart.jpg' },
    ], { userOverride: 'selected.jpg' });
    expect(result).toEqual({ provider: 'user', value: 'selected.jpg', source: 'user' });
  });

  it('orders artwork fallbacks by capability-specific policy and drops empty sources', () => {
    expect(artworkFallbackSources('poster', [
      { provider: 'omdb', source: 'omdb.jpg' },
      { provider: 'fanart', source: 'fanart.jpg' },
      { provider: 'tmdb', source: 'tmdb.jpg' },
      { provider: 'jikan', source: 'unlicensed.jpg' },
      { provider: 'omdb', source: null },
    ])).toEqual(['tmdb.jpg', 'fanart.jpg', 'omdb.jpg']);
  });
});
