import { describe, expect, it } from 'vitest';
import { rankHomeShelves } from './home-module-ranking';

describe('Home shelf ranking', () => {
  it('keeps the deliberate cold-start order until both sections have evidence', () => {
    expect(rankHomeShelves({})).toEqual(['recommendations', 'exploration']);
    expect(rankHomeShelves({ recommendations: { impressions: 12, successful: 4 } })).toEqual(['recommendations', 'exploration']);
    expect(rankHomeShelves({ recommendations: { impressions: 5, successful: 4 },
      exploration: { impressions: 12, successful: 8 } })).toEqual(['recommendations', 'exploration']);
  });

  it('moves a shelf up only when later high ratings show a clear, repeated difference', () => {
    expect(rankHomeShelves({ recommendations: { impressions: 20, successful: 2 },
      exploration: { impressions: 20, successful: 12 } })).toEqual(['exploration', 'recommendations']);
    expect(rankHomeShelves({ recommendations: { impressions: 20, successful: 6 },
      exploration: { impressions: 20, successful: 7 } })).toEqual(['recommendations', 'exploration']);
  });
});
