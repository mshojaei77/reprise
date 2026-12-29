import { fetchAllContent } from '@/lib/services/tmdb';

export async function GET() {
  try {
    return Response.json(await fetchAllContent());
  } catch {
    return Response.json(
      { error: { code: 'CATALOG_UNAVAILABLE', message: 'The catalogue is unavailable.' } },
      { status: 503 },
    );
  }
}
