import { getTVShowDetails } from '@/lib/services/tmdb';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const showId = Number(id);
  if (!Number.isSafeInteger(showId) || showId < 1) {
    return Response.json(
      { error: { code: 'INVALID_MEDIA_ID', message: 'TV id must be a positive integer.' } },
      { status: 400 },
    );
  }

  try {
    return Response.json(await getTVShowDetails(showId));
  } catch {
    return Response.json(
      { error: { code: 'TV_UNAVAILABLE', message: 'TV details are unavailable.' } },
      { status: 503 },
    );
  }
}
