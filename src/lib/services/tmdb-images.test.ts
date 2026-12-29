import { describe, expect, it } from 'vitest';
import { omdbPosterUrl, tmdbBackdropUrl, tmdbImageUrl, tmdbPosterUrl, tmdbProfileUrl } from '../media/images';

describe('TMDB image URLs', () => {
  it('uses the configured image base and a supported size', () => {
    expect(tmdbImageUrl('/poster.jpg', 'w500', 'https://images.example/t/p/'))
      .toBe('https://images.example/t/p/w500/poster.jpg');
    expect(tmdbImageUrl('/wide.jpg', 'w1280', 'https://images.example/t/p'))
      .toBe('https://images.example/t/p/w1280/wide.jpg');
    expect(tmdbImageUrl('poster.jpg', 'w500', 'https://images.example/t/p'))
      .toBe('https://images.example/t/p/w500/poster.jpg');
  });

  it('passes through existing HTTP URLs and rejects absent or unsafe paths', () => {
    expect(tmdbImageUrl(null)).toBeNull();
    expect(tmdbImageUrl('https://images.example/poster.jpg')).toBe('https://images.example/poster.jpg');
    expect(tmdbImageUrl('N/A')).toBeNull();
    expect(tmdbImageUrl('undefined')).toBeNull();
    expect(tmdbImageUrl('/../private.jpg')).toBeNull();
  });

  it('uses the media-specific TMDB sizes and filters OMDb missing posters', () => {
    expect(tmdbPosterUrl('/poster.jpg')).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
    expect(tmdbBackdropUrl('/backdrop.jpg')).toBe('https://image.tmdb.org/t/p/w1280/backdrop.jpg');
    expect(tmdbProfileUrl('/person.jpg')).toBe('https://image.tmdb.org/t/p/w185/person.jpg');
    expect(omdbPosterUrl('N/A')).toBeNull();
    expect(omdbPosterUrl('https://images.example/poster.jpg')).toBe('https://images.example/poster.jpg');
  });

  it('rejects unsupported image sizes', () => {
    expect(() => tmdbImageUrl('/poster.jpg', 'xlarge' as never)).toThrow(/unsupported/i);
  });
});
