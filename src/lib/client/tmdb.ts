import type { MovieDetails, TVShowDetails } from '@/types/tmdb';

async function getJSON<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    throw new Error(body?.error?.message ?? 'The catalogue request failed.');
  }
  return (await response.json()) as T;
}

export function getMovieDetails(id: number): Promise<MovieDetails> {
  return getJSON(`/api/tmdb/movie/${id}`);
}

export function getTVShowDetails(id: number): Promise<TVShowDetails> {
  return getJSON(`/api/tmdb/tv/${id}`);
}
