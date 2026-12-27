import type {
  Award,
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

const BASE_URL = 'https://api.themoviedb.org/3';
const API_KEY = process.env.NEXT_PUBLIC_TMDB_API_KEY;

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

function imageUrl(path: string | null | undefined): string | null {
  return path ? `https://image.tmdb.org/t/p/original${path}` : null;
}

async function request<T>(
  path: string,
  params: Record<string, string | number | boolean> = {},
): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);
  url.searchParams.set('api_key', API_KEY ?? '');
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`TMDB request failed (${response.status}) for ${path}`);
  }
  return (await response.json()) as T;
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

function awardMatches(awards: Award[] | undefined, query: string): Award[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return [];
  return (awards ?? []).filter((award) =>
    `${award.name} ${award.category}`.toLocaleLowerCase().includes(normalizedQuery),
  );
}

async function searchByAward(query: string): Promise<{ results: SearchResult[] }> {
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

  const [movieDetails, tvDetails] = await Promise.all([
    Promise.all(movies.results.map((movie) => getMovieDetails(movie.id))),
    Promise.all(shows.results.map((show) => getTVShowDetails(show.id))),
  ]);

  const movieResults: SearchResult[] = movieDetails.flatMap((item) => {
    const awards = awardMatches(item.awards, query);
    if (!awards.length) return [];
    return [{
      ...item,
      media_type: 'movie',
      metadata: {
        ...item,
        backdrop_path: imageUrl(item.backdrop_path),
        poster_path: imageUrl(item.poster_path),
      },
    }];
  });

  const tvResults: SearchResult[] = tvDetails.flatMap((item) => {
    const awards = awardMatches(item.awards, query);
    if (!awards.length) return [];
    return [{
      ...item,
      media_type: 'tv',
      metadata: {
        ...item,
        backdrop_path: imageUrl(item.backdrop_path),
        poster_path: imageUrl(item.poster_path),
      },
    }];
  });

  return {
    results: [...movieResults, ...tvResults].sort(
      (left, right) => (right.vote_average ?? 0) - (left.vote_average ?? 0),
    ),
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
    backdrop_path: imageUrl(item.backdrop_path),
    poster_path: imageUrl(item.poster_path),
    ...extra,
  };
  return {
    ...item,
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

function yearDistance(left: string | undefined, right: string | undefined): number | null {
  const firstYear = yearOf(left);
  const secondYear = yearOf(right);
  return firstYear === null || secondYear === null
    ? null
    : Math.abs(firstYear - secondYear);
}

function peopleIds(details: MovieDetails): number[] {
  return uniqueIds([
    ...(details.credits?.cast.slice(0, 5).map((person) => person.id) ?? []),
    ...(details.credits?.crew
      .filter((person) => person.job === 'Director')
      .map((person) => person.id) ?? []),
  ]);
}

function moviePeopleIds(details: MovieDetails): number[] {
  return uniqueIds([
    ...(details.credits?.cast.slice(0, 5).map((person) => person.id) ?? []),
    ...(details.credits?.crew
      .filter((person) => person.job === 'Director')
      .map((person) => person.id) ?? []),
  ]);
}

export async function getMovieDetails(movieId: number): Promise<MovieDetails> {
  const movie = await request<MovieDetails>(`/movie/${movieId}`, {
    append_to_response: 'credits,videos,similar,recommendations',
  });
  const genreIds = uniqueIds((movie.genres ?? []).map((genre) => genre.id));
  const currentPeople = new Set(peopleIds(movie));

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
  const candidates = new Map<number, Movie>();
  for (const candidate of [
    ...(movie.similar?.results ?? []),
    ...genreCandidates.flatMap((result) => result.results),
  ]) {
    if (candidate.id !== movieId) candidates.set(candidate.id, candidate as Movie);
  }

  const scored: SimilarMovie[] = await Promise.all(
    [...candidates.values()].map(async (candidate) => {
      const details = await request<MovieDetails>(`/movie/${candidate.id}`, {
        append_to_response: 'credits',
      });
      const candidatePeople = moviePeopleIds(details);
      const peopleMatches = candidatePeople.filter((id) => currentPeople.has(id)).length;
      const candidateGenres = uniqueIds((details.genres ?? []).map((genre) => genre.id));
      const genreMatches = candidateGenres.filter((id) => genreIds.includes(id)).length;
      const allGenresMatch =
        genreIds.length > 0 && genreIds.every((id) => candidateGenres.includes(id));
      const releaseYearDiff = yearDistance(details.release_date, movie.release_date);
      const popularityScore = Math.min((details.vote_count ?? 0) / 1000, 10);
      const releaseScore =
        releaseYearDiff === null ? 0 : (10 - Math.min(releaseYearDiff, 10)) * 5;
      const similarityScore =
        peopleMatches * 30 +
        genreMatches * 20 +
        (allGenresMatch ? 100 : 0) +
        releaseScore +
        popularityScore * 5;

      return {
        ...details,
        similarity_score: similarityScore,
        similarity_details: {
          people_matches: peopleMatches,
          genre_matches: genreMatches,
          all_genres_match: allGenresMatch,
          release_year_diff: releaseYearDiff,
          popularity_score: popularityScore,
          total_score: similarityScore,
        },
      };
    }),
  );

  return {
    ...movie,
    similar: {
      results: scored
        .sort((left, right) => (right.similarity_score ?? 0) - (left.similarity_score ?? 0))
        .slice(0, 20),
    },
  };
}

function tvPeopleIds(details: TVShowDetails): number[] {
  return uniqueIds([
    ...(details.credits?.cast.slice(0, 5).map((person) => person.id) ?? []),
    ...details.created_by.map((person) => person.id),
    ...(details.credits?.crew
      .filter((person) => ['Executive Producer', 'Showrunner'].includes(person.job ?? ''))
      .map((person) => person.id) ?? []),
  ]);
}

export async function getTVShowDetails(showId: number): Promise<TVShowDetails> {
  const show = await request<TVShowDetails>(`/tv/${showId}`, {
    append_to_response: 'credits,videos,similar,recommendations',
  });
  const genreIds = uniqueIds((show.genres ?? []).map((genre) => genre.id));
  const currentPeople = new Set(tvPeopleIds(show));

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
  const candidates = new Map<number, TVShow>();
  for (const candidate of [
    ...(show.similar?.results ?? []),
    ...genreCandidates.flatMap((result) => result.results),
  ]) {
    if (candidate.id !== showId) candidates.set(candidate.id, candidate as TVShow);
  }

  const scored: SimilarTVShow[] = await Promise.all(
    [...candidates.values()].map(async (candidate) => {
      const details = await request<TVShowDetails>(`/tv/${candidate.id}`, {
        append_to_response: 'credits',
      });
      const candidatePeople = tvPeopleIds(details);
      const peopleMatches = candidatePeople.filter((id) => currentPeople.has(id)).length;
      const candidateGenres = uniqueIds((details.genres ?? []).map((genre) => genre.id));
      const genreMatches = candidateGenres.filter((id) => genreIds.includes(id)).length;
      const allGenresMatch =
        genreIds.length > 0 && genreIds.every((id) => candidateGenres.includes(id));
      const releaseYearDiff = yearDistance(details.first_air_date, show.first_air_date);
      const popularityScore = Math.min((details.vote_count ?? 0) / 1000, 10);
      const networkMatch = (details.networks ?? []).some((network) =>
        (show.networks ?? []).some((currentNetwork) => currentNetwork.id === network.id),
      );
      const runtimeDiff = Math.abs(
        (details.episode_run_time?.[0] ?? 0) - (show.episode_run_time?.[0] ?? 0),
      );
      const runtimeScore = Math.max(0, 20 - Math.min(runtimeDiff, 20));
      const releaseScore =
        releaseYearDiff === null ? 0 : (10 - Math.min(releaseYearDiff, 10)) * 5;
      const similarityScore =
        peopleMatches * 30 +
        genreMatches * 20 +
        (allGenresMatch ? 100 : 0) +
        releaseScore +
        popularityScore * 5 +
        (networkMatch ? 50 : 0) +
        runtimeScore;

      return {
        ...details,
        similarity_score: similarityScore,
        similarity_details: {
          people_matches: peopleMatches,
          genre_matches: genreMatches,
          all_genres_match: allGenresMatch,
          release_year_diff: releaseYearDiff,
          popularity_score: popularityScore,
          network_match: networkMatch,
          runtime_score: runtimeScore,
          total_score: similarityScore,
        },
      };
    }),
  );

  return {
    ...show,
    similar: {
      results: scored
        .sort((left, right) => (right.similarity_score ?? 0) - (left.similarity_score ?? 0))
        .slice(0, 20),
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
    backdrop_path: imageUrl(item.backdrop_path),
    poster_path: imageUrl(item.poster_path),
  };
  return { ...item, media_type: mediaType, metadata };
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
