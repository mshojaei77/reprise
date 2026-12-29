import { searchMulti } from '@/lib/services/tmdb';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = (url.searchParams.get('query') ?? '').trim();
  const rawPage = Number(url.searchParams.get('page') ?? '1');
  if (!query || query.length > 200 || !Number.isInteger(rawPage) || rawPage < 1) {
    return Response.json(
      { error: { code: 'INVALID_SEARCH', message: 'Provide a search query and valid page.' } },
      { status: 400 },
    );
  }

  try {
    return Response.json(await searchMulti(query, rawPage));
  } catch {
    return Response.json(
      { error: { code: 'SEARCH_UNAVAILABLE', message: 'Search is temporarily unavailable.' } },
      { status: 503 },
    );
  }
}
