export interface AnimeResult {
    id: number;
    name: string;
    poster_path: string;
    vote_average: number;
}

export interface AnimeResponse {
    results: AnimeResult[];
}

export interface MALAnimeNode {
    id: number;
    title: string;
    main_picture?: {
        large?: string;
    };
    mean?: number;
}

export interface MALResponse {
    data?: Array<{
        node: MALAnimeNode;
    }>;
}
