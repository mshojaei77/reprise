import { describe, expect, it } from 'vitest';
import {
  buildCommunityRelativeProfile, comparePersonalCommunityRatings, communityRatingsForTitle,
  DEFAULT_COMMUNITY_RELATIVE_ADJUSTMENT,
} from './community-relative';

describe('community-relative evidence', () => {
  it('uses a neutral ranking adjustment until evidence demonstrates a benefit', () => {
    expect(DEFAULT_COMMUNITY_RELATIVE_ADJUSTMENT).toBe(0);
    expect(buildCommunityRelativeProfile([]).maximumAdjustment).toBe(0);
    expect(buildCommunityRelativeProfile([], 0.2).maximumAdjustment).toBe(0.2);
  });

  it('compares only identical rated titles with valid community observations', () => {
    const observations = communityRatingsForTitle({
      mediaId: 'film-a', kind: 'movie', communityRating: 7, communityVotes: 200,
      communityRatingProvider: 'tmdb', imdbRating: 8, imdbVotes: 500,
    });
    const comparisons = comparePersonalCommunityRatings([{
      mediaId: 'film-a', kind: 'movie', personalRating: 9, observations,
    }, {
      mediaId: 'film-b', kind: 'movie', personalRating: 8,
      observations: communityRatingsForTitle({
        mediaId: 'film-b', kind: 'movie', communityRating: 6, communityVotes: 50,
        communityRatingProvider: 'tmdb', imdbRating: null, imdbVotes: null,
      }),
    }, {
      mediaId: 'series-a', kind: 'series', personalRating: 8, observations,
    }]);

    expect(comparisons.find(item => item.source === 'tmdb' && item.mediaFormat === 'movie')).toMatchObject({
      matchedTitleCount: 2, averagePersonalRating: 8.5, averageCommunityRating: 6.5,
      averageRawDifference: 2, aboveCommunityCount: 2, belowCommunityCount: 0,
    });
    expect(comparisons.find(item => item.source === 'imdb')?.matchedTitleCount).toBe(1);
    expect(comparisons.find(item => item.source === 'tmdb' && item.mediaFormat === 'series')).toBeUndefined();
  });

  it('ignores malformed and cross-title observations instead of widening the comparison set', () => {
    const valid = communityRatingsForTitle({
      mediaId: 'film-a', kind: 'movie', communityRating: 6, communityVotes: null,
      communityRatingProvider: 'tmdb',
    })[0]!;
    const result = comparePersonalCommunityRatings([{
      mediaId: 'film-a', kind: 'movie', personalRating: 8,
      observations: [valid, { ...valid, canonicalTitleId: 'another-film' }, { ...valid, normalizedRating: 20 }],
    }]);
    expect(result).toHaveLength(1);
    expect(result[0].matchedTitleCount).toBe(1);
  });
});
