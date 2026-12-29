import type { Award } from '@/types/tmdb';

export interface AwardCandidate {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  releaseYear?: number;
  voteAverage?: number;
}

export interface AwardSearchResult<T extends AwardCandidate> {
  candidate: T;
  awards: Award[];
}

export function parseAwardText(
  text: string | null | undefined,
  releaseYear?: number,
): Award[] {
  const category = text?.trim();
  if (!category || category.toLowerCase() === 'n/a') return [];
  return [{
    name: 'Awards reported by OMDb',
    category,
    year: releaseYear ?? 'Unknown',
    result: /\bwon\b|\bwinner\b/i.test(category) ? 'won' : 'reported',
  }];
}

function normalizedTerms(query: string): string[] {
  const normalized = query.toLocaleLowerCase().trim();
  const aliases: Record<string, string[]> = {
    oscar: ['oscar', 'oscars', 'academy award', 'academy awards'],
    'academy award': ['oscar', 'oscars', 'academy award', 'academy awards'],
    emmy: ['emmy', 'emmys'],
    'golden globe': ['golden globe', 'golden globes'],
    'critics choice': ['critics choice', 'critics choices'],
  };
  return aliases[normalized] ?? [normalized];
}

export function awardTextMatches(query: string, awards: Award[]): boolean {
  const terms = normalizedTerms(query).filter(Boolean);
  if (!terms.length) return false;
  return awards.some((award) => {
    const text = `${award.name} ${award.category}`.toLocaleLowerCase();
    return terms.some((term) => text.includes(term));
  });
}

export async function searchAwards<T extends AwardCandidate>(
  query: string,
  candidates: T[],
  lookup: (candidate: T) => Promise<string | null>,
): Promise<Array<AwardSearchResult<T>>> {
  if (!query.trim()) return [];
  const results = await Promise.all(
    candidates.map(async (candidate) => ({
      candidate,
      awards: parseAwardText(await lookup(candidate), candidate.releaseYear),
    })),
  );
  return results
    .filter((result) => awardTextMatches(query, result.awards))
    .sort(
      (left, right) =>
        (right.candidate.voteAverage ?? 0) - (left.candidate.voteAverage ?? 0) ||
        left.candidate.id - right.candidate.id,
    );
}
