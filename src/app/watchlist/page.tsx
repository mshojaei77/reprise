import { Library } from '@/components/cinema/library';
import type { Params } from '@/lib/cinema/catalog';

export default function WatchlistPage({ searchParams }: { searchParams: Promise<Params> }) {
  return <Library params={searchParams} queue />;
}
