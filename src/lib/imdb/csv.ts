import { parse } from 'csv-parse/sync';

const COLUMNS = [
  'Const', 'Your Rating', 'Date Rated', 'Title', 'Original Title', 'URL', 'Title Type',
  'IMDb Rating', 'Runtime (mins)', 'Year', 'Genres', 'Num Votes', 'Release Date', 'Directors',
] as const;

export type ImdbMediaKind = 'movie' | 'series' | 'episode';

export type ImdbRatingRow = {
  imdbId: string;
  personalRating: number;
  ratedAt: string;
  title: string;
  originalTitle: string | null;
  imdbUrl: string | null;
  mediaKind: ImdbMediaKind;
  sourceType: string;
  imdbRating: number | null;
  runtimeMinutes: number | null;
  year: number | null;
  genres: string[];
  imdbVotes: number | null;
  releaseDate: string | null;
  releaseDatePrecision: 'day' | 'month' | 'year' | 'missing';
  directors: string[];
  sourceRow: Record<(typeof COLUMNS)[number], string>;
};

export type ImdbCsvSummary = {
  total: number;
  validated: number;
  uniqueImdbIds: number;
  typeCounts: Record<string, number>;
  averageRating: number | null;
  medianRating: number | null;
  rated8To10: number;
  rated9To10: number;
  rated1To4: number;
  earliestRatingDate: string | null;
  latestRatingDate: string | null;
  partialReleaseDates: number;
  missingRuntime: number;
  missingDirectors: number;
};

function dateOnly(value: string, label: string, row: number): string {
  const raw = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  const parts = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : slash
      ? [Number(slash[3]), Number(slash[1]), Number(slash[2])]
      : null;
  if (!parts) throw new Error(`Row ${row}: invalid ${label} date.`);
  const [year, month, day] = parts;
  const checked = new Date(Date.UTC(year, month - 1, day));
  if (checked.getUTCFullYear() !== year || checked.getUTCMonth() !== month - 1 || checked.getUTCDate() !== day) {
    throw new Error(`Row ${row}: invalid ${label} date.`);
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parsedReleaseDate(value: string, row: number): {
  date: string | null;
  precision: ImdbRatingRow['releaseDatePrecision'];
} {
  const raw = value.trim();
  if (!raw) return { date: null, precision: 'missing' };
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return { date: dateOnly(raw, 'release', row), precision: 'day' };
  }
  const month = /^(\d{4})-(\d{2})$/.exec(raw);
  if (month) {
    const year = Number(month[1]);
    const monthNumber = Number(month[2]);
    if (year < 1870 || monthNumber < 1 || monthNumber > 12) {
      throw new Error(`Row ${row}: invalid release date.`);
    }
    return { date: null, precision: 'month' };
  }
  if (/^(?:18|19|20|21)\d{2}$/.test(raw)) return { date: null, precision: 'year' };
  throw new Error(`Row ${row}: invalid release date.`);
}

function optionalNumber(
  value: string,
  label: string,
  row: number,
  max: number,
  integer = false,
): number | null {
  const raw = value.trim();
  if (!raw) return null;
  const number = Number(raw);
  if (!Number.isFinite(number) || number < 0 || number > max || (integer && !Number.isInteger(number))) {
    throw new Error(`Row ${row}: invalid ${label}.`);
  }
  return number;
}

function splitList(value: string): string[] {
  return [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
}

function sourceKind(sourceType: string): ImdbMediaKind | null {
  const normalized = sourceType.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (['movie', 'tv movie', 'video', 'short'].includes(normalized)) return 'movie';
  if (['tv series', 'tv mini series'].includes(normalized)) return 'series';
  if (normalized === 'tv episode') return 'episode';
  return null;
}

export function validateImdbCsv(input: string): { rows: ImdbRatingRow[]; summary: ImdbCsvSummary } {
  if (input.length > 25_000_000) throw new Error('IMDb export exceeds the 25 MB safety limit.');
  const parsed = parse(input, {
    bom: true,
    skip_empty_lines: true,
    relax_column_count: false,
    relax_quotes: false,
    trim: false,
  }) as string[][];
  const [headers, ...records] = parsed;
  if (!headers) throw new Error('IMDb export is empty.');
  const headerSet = new Set(headers);
  const missing = COLUMNS.filter(column => !headerSet.has(column));
  const extra = headers.filter(column => !COLUMNS.includes(column as (typeof COLUMNS)[number]));
  if (headers.length !== COLUMNS.length || missing.length || extra.length || headerSet.size !== headers.length) {
    throw new Error(`IMDb export has an invalid structure: missing columns ${missing.join(', ') || 'none'}; unexpected or duplicate columns ${extra.join(', ') || (headerSet.size !== headers.length ? 'duplicate header' : 'none')}.`);
  }
  const ids = new Set<string>();
  const types: Record<string, number> = {};
  const rows = records.map((values, index): ImdbRatingRow => {
    const rowNumber = index + 2;
    if (values.length !== headers.length) throw new Error(`Row ${rowNumber}: expected ${headers.length} columns.`);
    const sourceRow = Object.fromEntries(headers.map((header, position) => [header, values[position] ?? ''])) as
      Record<(typeof COLUMNS)[number], string>;
    const get = (column: (typeof COLUMNS)[number]) => sourceRow[column] ?? '';

    const imdbId = get('Const').trim();
    if (!/^tt\d{7,10}$/.test(imdbId)) throw new Error(`Row ${rowNumber}: invalid IMDb ID.`);
    if (ids.has(imdbId)) throw new Error(`Row ${rowNumber}: duplicate IMDb ID.`);
    ids.add(imdbId);

    const ratingRaw = get('Your Rating').trim();
    const personalRating = Number(ratingRaw);
    if (!/^(?:[1-9]|10)$/.test(ratingRaw) || !Number.isInteger(personalRating)) {
      throw new Error(`Row ${rowNumber}: personal rating must be an integer from 1 to 10.`);
    }

    const title = get('Title').trim();
    if (!title || title.length > 500) throw new Error(`Row ${rowNumber}: title is missing or too long.`);
    const sourceType = get('Title Type').trim();
    const mediaKind = sourceKind(sourceType);
    if (!mediaKind) throw new Error(`Row ${rowNumber}: unsupported IMDb title type.`);
    types[sourceType] = (types[sourceType] ?? 0) + 1;

    const ratedAt = dateOnly(get('Date Rated'), 'rating', rowNumber);
    const originalTitle = get('Original Title').trim() || null;
    const imdbUrl = get('URL').trim() || null;
    if (imdbUrl) {
      let url: URL;
      try {
        url = new URL(imdbUrl);
      } catch {
        throw new Error(`Row ${rowNumber}: invalid IMDb URL.`);
      }
      if (url.protocol !== 'https:' || !/(^|\.)imdb\.com$/i.test(url.hostname)
        || !url.pathname.includes(`/title/${imdbId}`)) {
        throw new Error(`Row ${rowNumber}: IMDb URL does not match the title ID.`);
      }
    }

    const imdbRating = optionalNumber(get('IMDb Rating'), 'IMDb rating', rowNumber, 10);
    const runtimeMinutes = optionalNumber(get('Runtime (mins)'), 'runtime', rowNumber, 10_000, true);
    if (runtimeMinutes === 0) throw new Error(`Row ${rowNumber}: runtime must be positive.`);
    const year = optionalNumber(get('Year'), 'release year', rowNumber, 9999, true);
    if (year !== null && year < 1870) throw new Error(`Row ${rowNumber}: release year is out of range.`);
    const imdbVotes = optionalNumber(get('Num Votes'), 'IMDb vote count', rowNumber, 2_147_483_647, true);
    const release = parsedReleaseDate(get('Release Date'), rowNumber);

    return {
      imdbId,
      personalRating,
      ratedAt,
      title,
      originalTitle,
      imdbUrl,
      mediaKind,
      sourceType,
      imdbRating,
      runtimeMinutes,
      year,
      genres: splitList(get('Genres')),
      imdbVotes,
      releaseDate: release.date,
      releaseDatePrecision: release.precision,
      directors: splitList(get('Directors')),
      sourceRow,
    };
  });

  const ratings = rows.map(row => row.personalRating).sort((a, b) => a - b);
  const middle = Math.floor(ratings.length / 2);
  const medianRating = ratings.length === 0 ? null : ratings.length % 2
    ? ratings[middle]
    : (ratings[middle - 1] + ratings[middle]) / 2;
  const dates = rows.map(row => row.ratedAt).sort();
  return {
    rows,
    summary: {
      total: rows.length,
      validated: rows.length,
      uniqueImdbIds: ids.size,
      typeCounts: types,
      averageRating: ratings.length
        ? Math.round(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length * 100) / 100
        : null,
      medianRating,
      rated8To10: ratings.filter(rating => rating >= 8).length,
      rated9To10: ratings.filter(rating => rating >= 9).length,
      rated1To4: ratings.filter(rating => rating <= 4).length,
      earliestRatingDate: dates[0] ?? null,
      latestRatingDate: dates[dates.length - 1] ?? null,
      partialReleaseDates: rows.filter(row => row.releaseDatePrecision === 'month' || row.releaseDatePrecision === 'year').length,
      missingRuntime: rows.filter(row => row.runtimeMinutes === null).length,
      missingDirectors: rows.filter(row => row.directors.length === 0).length,
    },
  };
}
