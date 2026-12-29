import 'server-only';
import { isOffline } from '@/lib/offline';

import type {
  CatalogItem,
  CatalogMetadata,
  Credit,
  Movie,
  MovieDetails,
  SearchPerson,
  SearchResult,
  SimilarMovie,
  SimilarTVShow,
  TVShow,
  TVShowDetails,
  TMDBMediaItem,
} from '@/types/tmdb';
import { parseAwardText, searchAwards, type AwardCandidate } from '@/lib/services/award-search';
import { mapWithConcurrency } from '@/lib/services/async';
import {
  selectCandidateMedia,
  scoreSeedSimilarity,
  type MediaFeatures,
} from '@/lib/services/similarity';
import { tmdbBackdropUrl, tmdbPosterUrl, tmdbProfileUrl } from '@/lib/media/images';
import { requestOmdbJson, requestTmdbJson } from '@/lib/services/provider-network';

const API_KEY = process.env.TMDB_API_KEY;
const OMDB_API_KEY = process.env.OMDB_API_KEY;

interface OmdbResponse {
  Response?: 'True' | 'False';
  Awards?: string;
  Error?: string;
}

interface OmdbAwardCandidate extends AwardCandidate {
  posterPath: string | null;
  backdropPath: string | null;
  imdbId?: string;
}

interface TmdbListResponse<T> {
  page?: number;
  results: T[];
  total_pages?: number;
  total_results?: number;
}

interface PersonCredits {
  movies: {
    cast: TMDBMediaItem[];
    crew: Array<TMDBMediaItem & Credit>;
  };
  tv: {
    cast: TMDBMediaItem[];
    crew: Array<TMDBMediaItem & Credit>;
  };
}

function imageFields(item: TMDBMediaItem) {
  const posterUrl = tmdbPosterUrl(item.poster_path);
  const backdropUrl = tmdbBackdropUrl(item.backdrop_path);
  return {
    poster_path: posterUrl,
    backdrop_path: backdropUrl,
    poster_url: posterUrl,
    backdrop_url: backdropUrl,
  };
}

function withCreditImages<T extends Credit>(credit: T): T {
  const profileUrl = tmdbProfileUrl(credit.profile_path);
  return { ...credit, profile_path: profileUrl, profile_url: profileUrl };
}

async function request<T>(
  path: string,
  params: Record<string, string | number | boolean> = {},
): Promise<T> {
  if (isOffline()) throw new Error('TMDB is disabled in offline mode');
  if (!API_KEY) throw new Error('TMDB_API_KEY is not configured');
  return requestTmdbJson<T>(path, params, API_KEY, { revalidateSeconds: 300 });
}

async function searchPeople(query: string): Promise<TmdbListResponse<SearchPerson>> {
  return request('/search/person', { query });
}

async function getPersonCredits(personId: number): Promise<PersonCredits> {
  const [movies, tv] = await Promise.all([
    request<{ cast: TMDBMediaItem[]; crew: Array<TMDBMediaItem & Credit> }>(
      `/person/${personId}/movie_credits`,
    ),
    request<{ cast: TMDBMediaItem[]; crew: Array<TMDBMediaItem & Credit> }>(
      `/person/${personId}/tv_credits`,
    ),
  ]);
  return { movies, tv };
}

async function lookupOmdbAwardText(imdbId: string | undefined): Promise<string | null> {
  if (isOffline()) return null;
  if (!OMDB_API_KEY || !imdbId) return null;
  try {
    const data = await requestOmdbJson<OmdbResponse>({ i: imdbId }, OMDB_API_KEY, { revalidateSeconds: 3600 });
    return data.Response === 'True' ? data.Awards ?? null : null;
  } catch {
    return null;
  }
}

async function searchByAward(query: string): Promise<{ results: SearchResult[] }> {
  if (!OMDB_API_KEY) {
    throw new Error('OMDB_API_KEY is required for award search');
  }
  const [movies, shows] = await Promise.all([
    request<TmdbListResponse<Movie>>('/discover/movie', {
      'vote_average.gte': 7,
      sort_by: 'vote_average.desc',
    }),
    request<TmdbListResponse<TVShow>>('/discover/tv', {
      'vote_average.gte': 7,
      sort_by: 'vote_average.desc',
    }),
  ]);

  const candidates: OmdbAwardCandidate[] = [
    ...movies.results.slice(0, 10).map((item) => ({
      id: item.id,
      mediaType: 'movie' as const,
      title: item.title,
      releaseYear: yearOf(item.release_date) ?? undefined,
      voteAverage: item.vote_average,
      posterPath: item.poster_path,
      backdropPath: item.backdrop_path,
    })),
    ...shows.results.slice(0, 10).map((item) => ({
      id: item.id,
      mediaType: 'tv' as const,
      title: item.name,
      releaseYear: yearOf(item.first_air_date) ?? undefined,
      voteAverage: item.vote_average,
      posterPath: item.poster_path,
      backdropPath: item.backdrop_path,
    })),
  ];

  const detailedCandidates = await mapWithConcurrency(candidates, 4, async (candidate) => {
    try {
      const details =
        candidate.mediaType === 'movie'
          ? await request<MovieDetails>(`/movie/${candidate.id}`)
          : await request<TVShowDetails>(`/tv/${candidate.id}`, {
              append_to_response: 'external_ids',
            });
      return {
        ...candidate,
        imdbId:
          candidate.mediaType === 'movie'
            ? (details as MovieDetails).imdb_id
            : (details as TVShowDetails).external_ids?.imdb_id,
      };
    } catch {
      return candidate;
    }
  });
  const matches = await searchAwards(query, detailedCandidates, (candidate) =>
    lookupOmdbAwardText(candidate.imdbId),
  );

  return {
    results: matches.map(({ candidate, awards }) => ({
      id: candidate.id,
      media_type: candidate.mediaType,
      title: candidate.mediaType === 'movie' ? candidate.title : undefined,
      name: candidate.mediaType === 'tv' ? candidate.title : undefined,
      release_date:
        candidate.mediaType === 'movie' && candidate.releaseYear
          ? `${candidate.releaseYear}-01-01`
          : undefined,
      first_air_date:
        candidate.mediaType === 'tv' && candidate.releaseYear
          ? `${candidate.releaseYear}-01-01`
          : undefined,
      poster_path: tmdbPosterUrl(candidate.posterPath),
      backdrop_path: tmdbBackdropUrl(candidate.backdropPath),
      vote_average: candidate.voteAverage,
      awards,
      poster_url: tmdbPosterUrl(candidate.posterPath),
      backdrop_url: tmdbBackdropUrl(candidate.backdropPath),
      metadata: {
        id: candidate.id,
        media_type: candidate.mediaType,
        title: candidate.mediaType === 'movie' ? candidate.title : undefined,
        name: candidate.mediaType === 'tv' ? candidate.title : undefined,
        poster_path: tmdbPosterUrl(candidate.posterPath),
        backdrop_path: tmdbBackdropUrl(candidate.backdropPath),
        poster_url: tmdbPosterUrl(candidate.posterPath),
        backdrop_url: tmdbBackdropUrl(candidate.backdropPath),
        vote_average: candidate.voteAverage,
        awards,
        matching_awards: awards,
      },
    })),
  };
}

function mediaTypeFor(item: SearchResult): 'movie' | 'tv' {
  if (item.media_type === 'tv' || (!item.title && item.name)) return 'tv';
  return 'movie';
}

function withSearchMetadata(
  item: TMDBMediaItem,
  mediaType: 'movie' | 'tv',
  extra: Partial<CatalogMetadata> & { cast_info?: string; role?: string } = {},
): SearchResult {
  const imageMetadata = {
    ...item,
    ...imageFields(item),
    ...extra,
  };
  return {
    ...item,
    ...imageFields(item),
    media_type: mediaType,
    metadata: imageMetadata,
  };
}

export async function searchMulti(
  query: string,
  page = 1,
): Promise<TmdbListResponse<SearchResult>> {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) return { results: [], page: 1, total_pages: 0, total_results: 0 };

  const awardKeywords = [
    'oscar',
    'academy award',
    'golden globe',
    'emmy',
    'critics choice',
  ];
  if (awardKeywords.some((keyword) => normalizedQuery.toLowerCase().includes(keyword))) {
    return searchByAward(normalizedQuery);
  }

  const [content, people] = await Promise.all([
    request<TmdbListResponse<SearchResult>>('/search/multi', {
      query: normalizedQuery,
      page,
      include_adult: false,
    }),
    searchPeople(normalizedQuery),
  ]);

  const relevantPeople = [...people.results]
    .sort((left, right) => right.popularity - left.popularity)
    .slice(0, 3);
  const credits = await Promise.all(
    relevantPeople.map((person) => getPersonCredits(person.id)),
  );

  const peopleResults: SearchResult[] = [];
  credits.forEach((personCredits, index) => {
    const person = relevantPeople[index];
    for (const item of personCredits.movies.cast) {
      if (item.poster_path) {
        peopleResults.push(withSearchMetadata(item, 'movie', {
          cast_info: `Featuring ${person.name}`,
          role: item.character || 'Cast',
        }));
      }
    }
    for (const item of personCredits.movies.crew) {
      if (item.poster_path && item.job === 'Director') {
        peopleResults.push(withSearchMetadata(item, 'movie', {
          cast_info: `Directed by ${person.name}`,
          role: 'Director',
        }));
      }
    }
    for (const item of personCredits.tv.cast) {
      if (item.poster_path) {
        peopleResults.push(withSearchMetadata(item, 'tv', {
          cast_info: `Featuring ${person.name}`,
          role: item.character || 'Cast',
        }));
      }
    }
    for (const item of personCredits.tv.crew) {
      if (item.poster_path && ['Director', 'Executive Producer'].includes(item.job ?? '')) {
        peopleResults.push(withSearchMetadata(item, 'tv', {
          cast_info: `${item.job} ${person.name}`,
          role: item.job,
        }));
      }
    }
  });

  const directResults = content.results
    .filter((item) => item.media_type !== 'person' && item.poster_path)
    .map((item) => withSearchMetadata(item, mediaTypeFor(item)));
  const uniqueResults = new Map<string, SearchResult>();
  for (const item of [...directResults, ...peopleResults]) {
    uniqueResults.set(`${item.media_type}:${item.id}`, item);
  }

  return {
    ...content,
    results: [...uniqueResults.values()].sort(
      (left, right) => (right.popularity ?? 0) - (left.popularity ?? 0),
    ),
  };
}

function uniqueIds(ids: number[]): number[] {
  return [...new Set(ids)];
}

function yearOf(date: string | undefined): number | null {
  if (!date) return null;
  const year = Number(date.slice(0, 4));
  return Number.isInteger(year) && year > 0 ? year : null;
}

function movieFeatures(details: MovieDetails): MediaFeatures {
  const people = new Map<number, { id: number; name: string; role?: string }>();
  for (const person of details.credits?.cast.slice(0, 5) ?? []) {
    people.set(person.id, { id: person.id, name: person.name, role: 'cast' });
  }
  for (const person of details.credits?.crew ?? []) {
    if (person.job === 'Director') {
      people.set(person.id, { id: person.id, name: person.name, role: person.job });
    }
  }
  const releaseYear = yearOf(details.release_date);
  return {
    id: details.id,
    title: details.title,
    mediaType: 'movie',
    genres: (details.genres ?? []).map(({ id, name }) => ({ id, name })),
    people: [...people.values()],
    ...(releaseYear === null ? {} : { releaseYear }),
    voteCount: details.vote_count,
  };
}

function tvFeatures(details: TVShowDetails): MediaFeatures {
  const people = new Map<number, { id: number; name: string; role?: string }>();
  for (const person of details.credits?.cast.slice(0, 5) ?? []) {
    people.set(person.id, { id: person.id, name: person.name, role: 'cast' });
  }
  for (const person of details.created_by ?? []) {
    people.set(person.id, { id: person.id, name: person.name, role: 'creator' });
  }
  for (const person of details.credits?.crew ?? []) {
    if (['Executive Producer', 'Showrunner'].includes(person.job ?? '')) {
      people.set(person.id, { id: person.id, name: person.name, role: person.job });
    }
  }
  const releaseYear = yearOf(details.first_air_date);
  return {
    id: details.id,
    title: details.name,
    mediaType: 'tv',
    genres: (details.genres ?? []).map(({ id, name }) => ({ id, name })),
    people: [...people.values()],
    ...(releaseYear === null ? {} : { releaseYear }),
    voteCount: details.vote_count,
    networkIds: (details.networks ?? []).map((network) => network.id),
    runtimeMinutes: details.episode_run_time?.[0],
  };
}

export async function getMovieDetails(movieId: number): Promise<MovieDetails> {
  const movie = await request<MovieDetails>(`/movie/${movieId}`, {
    append_to_response: 'credits,videos,similar,recommendations',
  });
  const genreIds = uniqueIds((movie.genres ?? []).map((genre) => genre.id));

  const genreCandidates = await Promise.all(
    genreIds.map((genreId) =>
      request<TmdbListResponse<Movie>>('/discover/movie', {
        with_genres: genreId,
        sort_by: 'vote_count.desc',
        'vote_count.gte': 100,
        page: 1,
      }),
    ),
  );
  const candidates = selectCandidateMedia(
    [
    ...(movie.similar?.results ?? []),
    ...(movie.recommendations?.results ?? []),
    ...genreCandidates.flatMap((result) => result.results),
    ].map((candidate) => ({ ...candidate, voteCount: candidate.vote_count })),
    movieId,
    16,
  );

  const scoredResults = await mapWithConcurrency<
    (typeof candidates)[number],
    SimilarMovie | null
  >(candidates, 4, async (candidate) => {
    try {
      const details = await request<MovieDetails>(`/movie/${candidate.id}`, {
        append_to_response: 'credits',
      });
      const similarity = scoreSeedSimilarity(movieFeatures(movie), movieFeatures(details));

      return {
        ...details,
        similarity_score: similarity.score,
        similarity_raw_score: similarity.rawScore,
        similarity_reasons: similarity.reasons,
      };
    } catch {
      return null;
    }
  });
  const scored: SimilarMovie[] = scoredResults.filter(
    (item): item is SimilarMovie => item !== null,
  );
  const awards = parseAwardText(
    await lookupOmdbAwardText(movie.imdb_id),
    yearOf(movie.release_date) ?? undefined,
  );

  return {
    ...movie,
    ...imageFields(movie),
    credits: movie.credits
      ? {
          cast: movie.credits.cast.map(withCreditImages),
          crew: movie.credits.crew.map(withCreditImages),
        }
      : movie.credits,
    awards,
    similar: {
      results: scored
        .sort((left, right) => right.similarity_score - left.similarity_score)
        .slice(0, 20)
        .map((item) => ({ ...item, ...imageFields(item) })),
    },
  };
}

export async function getTVShowDetails(showId: number): Promise<TVShowDetails> {
  const show = await request<TVShowDetails>(`/tv/${showId}`, {
    append_to_response: 'credits,videos,similar,recommendations',
  });
  const genreIds = uniqueIds((show.genres ?? []).map((genre) => genre.id));

  const genreCandidates = await Promise.all(
    genreIds.map((genreId) =>
      request<TmdbListResponse<TVShow>>('/discover/tv', {
        with_genres: genreId,
        sort_by: 'vote_count.desc',
        'vote_count.gte': 100,
        page: 1,
      }),
    ),
  );
  const candidates = selectCandidateMedia(
    [
    ...(show.similar?.results ?? []),
    ...(show.recommendations?.results ?? []),
    ...genreCandidates.flatMap((result) => result.results),
    ].map((candidate) => ({ ...candidate, voteCount: candidate.vote_count })),
    showId,
    16,
  );

  const scoredResults = await mapWithConcurrency<
    (typeof candidates)[number],
    SimilarTVShow | null
  >(candidates, 4, async (candidate) => {
    try {
      const details = await request<TVShowDetails>(`/tv/${candidate.id}`, {
        append_to_response: 'credits',
      });
      const similarity = scoreSeedSimilarity(tvFeatures(show), tvFeatures(details));

      return {
        ...details,
        similarity_score: similarity.score,
        similarity_raw_score: similarity.rawScore,
        similarity_reasons: similarity.reasons,
      };
    } catch {
      return null;
    }
  });
  const scored: SimilarTVShow[] = scoredResults.filter(
    (item): item is SimilarTVShow => item !== null,
  );
  const awards = parseAwardText(
    await lookupOmdbAwardText(show.external_ids?.imdb_id),
    yearOf(show.first_air_date) ?? undefined,
  );

  return {
    ...show,
    ...imageFields(show),
    created_by: show.created_by.map(withCreditImages),
    credits: show.credits
      ? {
          cast: show.credits.cast.map(withCreditImages),
          crew: show.credits.crew.map(withCreditImages),
        }
      : show.credits,
    awards,
    similar: {
      results: scored
        .sort((left, right) => right.similarity_score - left.similarity_score)
        .slice(0, 20)
        .map((item) => ({ ...item, ...imageFields(item) })),
    },
  };
}

function withCatalogMetadata(
  item: TMDBMediaItem,
  mediaType: 'movie' | 'tv',
): CatalogItem {
  const metadata: CatalogMetadata = {
    ...item,
    media_type: mediaType,
    ...imageFields(item),
  };
  return { ...item, ...imageFields(item), media_type: mediaType, metadata };
}

export async function fetchAllContent(page = 1): Promise<{
  movies: CatalogItem[];
  tvShows: CatalogItem[];
  totalPages: { movies: number; tvShows: number };
}> {
  const pageNumbers = Array.from({ length: 13 }, (_, index) => page + index);
  const [moviePages, tvPages] = await Promise.all([
    Promise.all(
      pageNumbers.map((pageNumber) =>
        request<TmdbListResponse<Movie>>('/discover/movie', { page: pageNumber }),
      ),
    ),
    Promise.all(
      pageNumbers.map((pageNumber) =>
        request<TmdbListResponse<TVShow>>('/discover/tv', { page: pageNumber }),
      ),
    ),
  ]);

  const movies = new Map<number, Movie>();
  const tvShows = new Map<number, TVShow>();
  for (const item of moviePages.flatMap((result) => result.results)) {
    movies.set(item.id, item);
  }
  for (const item of tvPages.flatMap((result) => result.results)) {
    tvShows.set(item.id, item);
  }

  return {
    movies: [...movies.values()].map((item) => withCatalogMetadata(item, 'movie')),
    tvShows: [...tvShows.values()].map((item) => withCatalogMetadata(item, 'tv')),
    totalPages: {
      movies: Math.max(...moviePages.map((result) => result.total_pages ?? 1)),
      tvShows: Math.max(...tvPages.map((result) => result.total_pages ?? 1)),
    },
  };
}
