import { getMovieDetails } from '@/lib/services/tmdb';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const movieId = Number(id);
  if (!Number.isSafeInteger(movieId) || movieId < 1) {
    return Response.json(
      { error: { code: 'INVALID_MEDIA_ID', message: 'Movie id must be a positive integer.' } },
      { status: 400 },
    );
  }

  try {
    return Response.json(await getMovieDetails(movieId));
  } catch {
    return Response.json(
      { error: { code: 'MOVIE_UNAVAILABLE', message: 'Movie details are unavailable.' } },
      { status: 503 },
    );
  }
}
