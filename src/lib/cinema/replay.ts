export type ReplayPeriod = 'month' | 'quarter' | 'year';
export type ReplayWindow = {
  period: ReplayPeriod;
  year: number;
  slot: number | null;
  start: Date;
  end: Date;
  previousStart: Date;
  previousEnd: Date;
  label: string;
  previousLabel: string;
};

const monthName = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });

function monthLabel(date: Date, long = false): string {
  return `${(long ? monthName : shortMonth).format(date)} ${date.getUTCFullYear()}`;
}

export function replayWindow(period: ReplayPeriod, year: number, slot: number): ReplayWindow {
  if (!Number.isInteger(year) || year < 1870 || year > 9999) throw new RangeError('Replay year is invalid.');
  if (period === 'month' && (!Number.isInteger(slot) || slot < 1 || slot > 12)) {
    throw new RangeError('Replay month is invalid.');
  }
  if (period === 'quarter' && (!Number.isInteger(slot) || slot < 1 || slot > 4)) {
    throw new RangeError('Replay quarter is invalid.');
  }
  const duration = period === 'year' ? 12 : period === 'quarter' ? 3 : 1;
  const startMonth = period === 'year' ? 0 : period === 'quarter' ? (slot - 1) * 3 : slot - 1;
  const start = new Date(Date.UTC(year, startMonth, 1));
  const end = new Date(Date.UTC(year, startMonth + duration, 1));
  const previousStart = new Date(Date.UTC(year, startMonth - duration, 1));
  const previousEnd = start;
  const label = period === 'year' ? String(year)
    : period === 'quarter' ? `Q${slot} ${year}` : monthLabel(start, true);
  const previousLabel = period === 'year' ? String(year - 1)
    : period === 'quarter'
      ? `Q${Math.floor(((previousStart.getUTCMonth()) / 3)) + 1} ${previousStart.getUTCFullYear()}`
      : monthLabel(previousStart, true);
  return { period, year, slot: period === 'year' ? null : slot, start, end, previousStart, previousEnd, label, previousLabel };
}

export type ReplayRating = { rating: number | null; ratedAt: Date | null; genres: readonly string[] };
export type ReplayViewing = { kind: 'watch_completed' | 'rewatch_completed'; occurredAt: Date };
export type ReplayEvolution = {
  genre: string;
  currentAverage: number;
  previousAverage: number;
  currentCount: number;
  previousCount: number;
  change: number;
};
export type ReplaySummary = {
  label: string;
  previousLabel: string;
  watchEvents: number;
  rewatches: number;
  ratingCount: number;
  average: string;
  topGenre: string | null;
  evolution: ReplayEvolution[];
};

function rounded(value: number): number {
  return Math.round(value * 10) / 10;
}

function genreRatings(ratings: readonly ReplayRating[], start: Date, end: Date): Map<string, number[]> {
  const grouped = new Map<string, number[]>();
  for (const item of ratings) {
    if (item.rating === null || !item.ratedAt || item.ratedAt < start || item.ratedAt >= end) continue;
    for (const genre of new Set(item.genres.map(value => value.trim()).filter(Boolean))) {
      const values = grouped.get(genre) ?? [];
      values.push(item.rating);
      grouped.set(genre, values);
    }
  }
  return grouped;
}

export function summarizeReplay(
  window: ReplayWindow,
  ratings: readonly ReplayRating[],
  viewings: readonly ReplayViewing[],
): ReplaySummary {
  const inPeriod = (date: Date, start: Date, end: Date) => date >= start && date < end;
  const currentRatings = ratings.filter(item => item.rating !== null && item.ratedAt &&
    inPeriod(item.ratedAt, window.start, window.end));
  const currentAverage = currentRatings.length
    ? (currentRatings.reduce((sum, item) => sum + (item.rating ?? 0), 0) / currentRatings.length).toFixed(1)
    : '—';
  const currentGenres = genreRatings(ratings, window.start, window.end);
  const previousGenres = genreRatings(ratings, window.previousStart, window.previousEnd);
  const evolution = [...currentGenres.entries()].flatMap(([genre, current]) => {
    const previous = previousGenres.get(genre);
    if (!previous || current.length < 2 || previous.length < 2) return [];
    const currentMean = current.reduce((sum, value) => sum + value, 0) / current.length;
    const previousMean = previous.reduce((sum, value) => sum + value, 0) / previous.length;
    const change = rounded(currentMean - previousMean);
    return Math.abs(change) >= 0.5 ? [{ genre, currentAverage: rounded(currentMean),
      previousAverage: rounded(previousMean), currentCount: current.length, previousCount: previous.length, change }] : [];
  }).sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.genre.localeCompare(b.genre)).slice(0, 3);
  const topGenre = [...currentGenres.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  const currentViewings = viewings.filter(item => inPeriod(item.occurredAt, window.start, window.end));
  return {
    label: window.label,
    previousLabel: window.previousLabel,
    watchEvents: currentViewings.length,
    rewatches: currentViewings.filter(item => item.kind === 'rewatch_completed').length,
    ratingCount: currentRatings.length,
    average: currentAverage,
    topGenre,
    evolution,
  };
}
