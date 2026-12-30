import { redirectLegacyTitle } from '@/lib/cinema/legacy-title-redirect';

export const dynamic = 'force-dynamic';

export default async function MoviePage({ params }: { params: Promise<{ id: string }> }) {
  return redirectLegacyTitle('movie', (await params).id);
}
