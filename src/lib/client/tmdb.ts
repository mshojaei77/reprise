import type {
  CatalogResponse,
  MovieDetails,
  SearchResult,
  TVShowDetails,
} from '@/types/tmdb';

interface SearchResponse {
  page?: number;
  results: SearchResult[];
  total_pages?: number;
  total_results?: number;
}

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

export function fetchAllContent(): Promise<CatalogResponse> {
  return getJSON('/api/tmdb/catalog');
}

export function searchMulti(query: string, page = 1): Promise<SearchResponse> {
  const params = new URLSearchParams({ query, page: String(page) });
  return getJSON(`/api/tmdb/search?${params}`);
}

export function getMovieDetails(id: number): Promise<MovieDetails> {
  return getJSON(`/api/tmdb/movie/${id}`);
}

export function getTVShowDetails(id: number): Promise<TVShowDetails> {
  return getJSON(`/api/tmdb/tv/${id}`);
}
