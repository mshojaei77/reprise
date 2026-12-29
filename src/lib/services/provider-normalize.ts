const MONTHS: Record<string, number> = {
  Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6,
  Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12,
};

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseProviderRating(value: string | null | undefined): number | null {
  const raw = value?.trim() ?? '';
  if (!/^(?:\d{1,2})(?:\.\d{1,2})?$/.test(raw)) return null;
  const rating = Number(raw);
  return Number.isFinite(rating) && rating >= 0 && rating <= 10 ? rating : null;
}

export function parseProviderScore(value: string | null | undefined, max = 100): number | null {
  const raw = value?.trim() ?? '';
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(raw) || !Number.isFinite(max) || max < 0) return null;
  const score = Number(raw);
  return Number.isFinite(score) && score >= 0 && score <= max ? score : null;
}

export function parseProviderVotes(value: string | null | undefined): number | null {
  const raw = value?.trim() ?? '';
  if (!/^\d{1,3}(?:,\d{3})*$|^\d+$/.test(raw)) return null;
  const count = Number(raw.replaceAll(',', ''));
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function parseProviderRuntime(value: string | null | undefined): number | null {
  const match = /^(\d+)\s+min$/i.exec(value?.trim() ?? '');
  if (!match) return null;
  const minutes = Number(match[1]);
  return Number.isSafeInteger(minutes) && minutes > 0 && minutes <= 10_000 ? minutes : null;
}

export function parseProviderDate(value: string | null | undefined): string | null {
  const raw = value?.trim() ?? '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const omdb = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(raw);
  if (!omdb) return null;
  const month = MONTHS[omdb[2]];
  if (!month) return null;
  return validDate(Number(omdb[3]), month, Number(omdb[1]));
}

export function parseReleaseYear(value: string | null | undefined): number | null {
  const match = /(?:^|\D)((?:18|19|20|21)\d{2})(?:\D|$)/.exec(value?.trim() ?? '');
  if (!match) return null;
  const year = Number(match[1]);
  return year >= 1870 && year <= 2199 ? year : null;
}
