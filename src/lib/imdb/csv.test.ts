import { describe, expect, it } from 'vitest';
import { validateImdbCsv } from './csv';

const header = [
  'Const', 'Your Rating', 'Date Rated', 'Title', 'Original Title', 'URL', 'Title Type',
  'IMDb Rating', 'Runtime (mins)', 'Year', 'Genres', 'Num Votes', 'Release Date', 'Directors',
].join(',');

function row(values: string[]) {
  return values.map(value => `"${value.replaceAll('"', '""')}"`).join(',');
}

describe('validateImdbCsv', () => {
  it('preserves rating dates and source types while normalizing catalog kinds', () => {
    const csv = [
      header,
      row(['tt1234567', '9', '2026-12-27', 'A Film', 'Un titre', 'https://www.imdb.com/title/tt1234567/', 'Movie',
        '8.1', '120', '2026', 'Drama, Mystery', '12000', '2026-04-03', 'A Director']),
      row(['tt1234568', '6', '7/8/2022', 'An Episode', '', 'https://www.imdb.com/title/tt1234568/', 'TV Episode',
        '', '', '2020', '', '0', '', '']),
      row(['tt1234569', '4', '2022-01-03', 'A Short', '', '', 'Short', '', '', '1975',
        '', '', '1975-12', '']),
      '',
    ].join('\n');

    const result = validateImdbCsv(csv);

    expect(result.summary).toMatchObject({
      total: 3,
      validated: 3,
      uniqueImdbIds: 3,
      missingRuntime: 2,
      missingDirectors: 2,
      partialReleaseDates: 1,
      typeCounts: { Movie: 1, 'TV Episode': 1, Short: 1 },
    });
    expect(result.rows[0]).toMatchObject({
      imdbId: 'tt1234567',
      personalRating: 9,
      ratedAt: '2026-12-27',
      title: 'A Film',
      originalTitle: 'Un titre',
      mediaKind: 'movie',
      genres: ['Drama', 'Mystery'],
      directors: ['A Director'],
    });
    expect(result.rows[1]).toMatchObject({
      mediaKind: 'episode',
      sourceType: 'TV Episode',
      ratedAt: '2022-07-08',
      runtimeMinutes: null,
      directors: [],
    });
    expect(result.rows[2]).toMatchObject({
      mediaKind: 'movie',
      sourceType: 'Short',
      releaseDate: null,
      year: 1975,
    });
  });

  it('rejects duplicate IMDb identities before any database work', () => {
    const first = row(['tt1234567', '8', '2026-01-01', 'One', '', '', 'Movie', '', '', '', '', '', '', '']);
    const second = row(['tt1234567', '7', '2026-01-02', 'Two', '', '', 'Movie', '', '', '', '', '', '', '']);

    expect(() => validateImdbCsv([header, first, second].join('\n'))).toThrow(/duplicate IMDb ID/i);
  });

  it('rejects malformed ratings and dates with a row number', () => {
    const badRating = row(['tt1234567', '10.5', '2026-01-01', 'One', '', '', 'Movie', '', '', '', '', '', '', '']);
    expect(() => validateImdbCsv([header, badRating].join('\n'))).toThrow(/row 2.*rating/i);

    const badDate = row(['tt1234567', '8', '2026-02-30', 'One', '', '', 'Movie', '', '', '', '', '', '', '']);
    expect(() => validateImdbCsv([header, badDate].join('\n'))).toThrow(/row 2.*date/i);
  });

  it('requires the complete IMDb export schema', () => {
    expect(() => validateImdbCsv('Const,Title\n')).toThrow(/missing columns/i);
  });

  it('accepts a structurally valid empty export for an explicit complete-snapshot removal', () => {
    const result = validateImdbCsv(`${header}\n`);
    expect(result.rows).toEqual([]);
    expect(result.summary).toMatchObject({
      total: 0, validated: 0, uniqueImdbIds: 0, averageRating: null, medianRating: null,
      earliestRatingDate: null, latestRatingDate: null,
    });
  });
});
