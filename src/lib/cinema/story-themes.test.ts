import { describe, expect, it } from 'vitest';
import { buildStoryInterests, classifyStoryFeatures } from './story-themes';

describe('canonical story themes', () => {
  it('normalizes related provider keywords and ignores generic labels', () => {
    const features = classifyStoryFeatures([
      'vengeance',
      'revenge killing',
      'seeking revenge',
      'bank robbery',
      'art theft',
      'Action',
      'story',
      'duringcreditsstinger',
    ]);

    expect(features.map(item => item.canonicalThemeId)).toEqual(['revenge', 'heist']);
    expect(features[0].sourceTerms).toEqual(['revenge killing', 'seeking revenge', 'vengeance']);
  });

  it('ranks story interests from independent positive and negative evidence', () => {
    const interests = buildStoryInterests([
      { mediaId: 'revenge-1', title: 'The First Story', rating: 10, themes: ['vengeance'] },
      { mediaId: 'revenge-2', title: 'The Second Story', rating: 9, themes: ['revenge killing'] },
      { mediaId: 'revenge-3', title: 'The Third Story', rating: 2, themes: ['revenge'] },
      { mediaId: 'other', title: 'A Different Story', rating: 6, themes: ['friendship'] },
    ]);

    expect(interests[0]).toMatchObject({
      canonicalThemeId: 'revenge',
      displayLabel: 'Revenge',
      semanticCategory: 'story-theme',
      independentSupport: 2,
      supportingTitleIds: ['revenge-1', 'revenge-2'],
      conflictingTitleIds: ['revenge-3'],
      provenance: ['tmdb-keyword'],
      discoveryFilterOrQuery: { parameter: 'story', value: 'revenge' },
    });
    expect(interests[0].affinity).toBeGreaterThan(0);
    expect(interests[0].evidenceConfidence).toBeGreaterThan(0);
  });

  it('reduces episode-heavy evidence and keeps representative works independent', () => {
    const interests = buildStoryInterests([
      ...Array.from({ length: 8 }, (_, index) => ({
        mediaId: `episode-${index}`,
        title: `Episode ${index}`,
        rating: 10,
        themes: ['revenge'],
        parentSeriesId: 'same-series',
      })),
      { mediaId: 'separate-film', title: 'Separate Film', rating: 9, themes: ['revenge'] },
    ]);

    const revenge = interests.find(item => item.canonicalThemeId === 'revenge');
    expect(revenge?.independentSupport).toBe(2);
    expect(revenge?.effectivePositiveSupport).toBeLessThan(5);
    expect(revenge?.supportingTitleIds).toHaveLength(2);
  });

  it('can use an explicit story phrase in a plot overview without treating genres as themes', () => {
    const features = classifyStoryFeatures([], 'A detective investigates a murder mystery.');

    expect(features.map(item => item.canonicalThemeId)).toEqual(['investigation', 'detectives']);
  });
});
