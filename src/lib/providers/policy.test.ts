import { describe, expect, it } from 'vitest';
import { providerArtworkAccess } from './policy';

describe('provider artwork access', () => {
  it('allows permitted artwork retrieval while TMDB persistent caching is disabled', () => {
    expect(providerArtworkAccess('tmdb', false)).toEqual({
      canRetrieve: true,
      canUseCache: false,
      canPersist: false,
    });
  });

  it('keeps retrieval disabled when provider policy does not permit artwork delivery', () => {
    expect(providerArtworkAccess('anilist', true)).toEqual({
      canRetrieve: false,
      canUseCache: false,
      canPersist: false,
    });
  });
});
