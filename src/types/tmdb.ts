export interface Genre {
  id: number;
  name: string;
}

export interface Credit {
  id: number;
  name: string;
  profile_path: string | null;
  profile_url?: string | null;
  character?: string;
  job?: string;
  department?: string;
  credit_id?: string;
}

export interface Video {
  id: string;
  key: string;
  name: string;
  site: string;
  type: string;
}

export interface Award {
  id?: number | string;
  name: string;
  category: string;
  year: number | string;
  result?: string;
}

export interface ProductionCountry {
  iso_3166_1: string;
  name: string;
}

export interface ProductionCompany {
  id: number;
  name: string;
  logo_path?: string | null;
  origin_country?: string;
}

export interface Network {
  id: number;
  name: string;
  logo_path?: string | null;
  origin_country?: string;
}

export interface Season {
  id: number;
  name: string;
  episode_count: number;
  air_date: string | null;
  season_number: number;
}

export interface SimilarityDetails {
  people_matches: number;
  genre_matches: number;
  all_genres_match: boolean;
  release_year_diff: number | null;
  popularity_score: number;
  network_match?: boolean;
  runtime_score?: number;
  total_score: number;
}

export interface TMDBMediaItem {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  poster_url?: string | null;
  backdrop_url?: string | null;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  original_language?: string;
  genre_ids?: number[];
  genres?: Genre[];
  media_type?: 'movie' | 'tv' | 'person';
  character?: string;
  job?: string;
}

export interface MediaBase {
  id: number;
  poster_path: string | null;
  backdrop_path: string | null;
  poster_url?: string | null;
  backdrop_url?: string | null;
  overview: string;
  vote_average: number;
  vote_count: number;
  popularity: number;
  original_language: string;
  genre_ids?: number[];
  genres?: Genre[];
}

export interface Movie extends MediaBase {
  title: string;
  release_date: string;
  original_title: string;
  adult: boolean;
  video: boolean;
}

export interface TVShow extends MediaBase {
  name: string;
  first_air_date: string;
  original_name: string;
  origin_country: string[];
}

export interface SearchPerson {
  id: number;
  name: string;
  popularity: number;
}

export interface SearchResult extends TMDBMediaItem {
  awards?: Award[];
  metadata?: CatalogMetadata & {
    cast_info?: string;
    role?: string;
    matching_awards?: Award[];
  };
}

export interface MovieDetails extends Movie {
  imdb_id?: string;
  budget: number;
  genres: Genre[];
  homepage: string | null;
  runtime: number;
  status: string;
  tagline: string | null;
  revenue: number;
  credits?: {
    cast: Credit[];
    crew: Credit[];
  };
  videos?: {
    results: Video[];
  };
  similar?: {
    results: SimilarMovie[];
  };
  recommendations?: {
    results: Movie[];
  };
  awards?: Award[];
  production_companies?: ProductionCompany[];
  production_countries?: ProductionCountry[];
}

export interface SimilarMovie extends Movie {
  similarity_score: number;
  similarity_raw_score: number;
  similarity_reasons: string[];
}

export interface TVShowDetails extends TVShow {
  external_ids?: {
    imdb_id?: string;
  };
  created_by: Credit[];
  episode_run_time: number[];
  homepage: string | null;
  in_production: boolean;
  languages: string[];
  last_air_date: string;
  number_of_episodes: number;
  number_of_seasons: number;
  status: string;
  type?: string;
  seasons?: Season[];
  networks?: Network[];
  next_episode_to_air?: {
    episode_number: number;
    air_date: string;
  } | null;
  credits?: {
    cast: Credit[];
    crew: Credit[];
  };
  videos?: {
    results: Video[];
  };
  similar?: {
    results: SimilarTVShow[];
  };
  recommendations?: {
    results: TVShow[];
  };
  awards?: Award[];
  production_countries?: ProductionCountry[];
}

export interface SimilarTVShow extends TVShow {
  similarity_score: number;
  similarity_raw_score: number;
  similarity_reasons: string[];
}

export interface CatalogMetadata extends TMDBMediaItem {
  runtime?: number;
  awards?: Award[];
}

export interface CatalogItem extends TMDBMediaItem {
  metadata?: CatalogMetadata;
}

export interface CatalogResponse {
  movies: CatalogItem[];
  tvShows: CatalogItem[];
  totalPages: {
    movies: number;
    tvShows: number;
  };
}

export interface TrendingMoviesResponse {
  page: number;
  results: Movie[];
  total_pages: number;
  total_results: number;
}

export interface TrendingTVShowsResponse {
  page: number;
  results: TVShow[];
  total_pages: number;
  total_results: number;
}
