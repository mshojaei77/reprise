import { redirectLegacyTitle } from '@/lib/cinema/legacy-title-redirect';

export const dynamic = 'force-dynamic';

export default async function TVPage({ params }: { params: Promise<{ id: string }> }) {
  return redirectLegacyTitle('series', (await params).id);
}
