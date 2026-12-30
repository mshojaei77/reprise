import Link from 'next/link';
import { and, eq } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { interactionState } from '@/lib/db/schema';
import { activeProfile } from '@/lib/local-session';
import { isValidPersonalRating } from '@/lib/cinema/rating-rules';

export async function Tracking({ mediaId }: { mediaId: string }) {
  const profileId = await activeProfile();
  const db = getDatabase();
  if (!profileId || !db) return <Link href="/profile" className="underline">Sign in to track this title</Link>;

  const [state] = await db.select().from(interactionState).where(and(
    eq(interactionState.profileId, profileId), eq(interactionState.mediaId, mediaId),
  ));
  const rating = isValidPersonalRating(state?.rating) ? `${state.rating}/10` : 'Needs a rating';

  return <div className="space-y-3">
    <p>{state?.watchCount ?? 0} confirmed viewings · {state?.rewatchCount ?? 0} rewatches · {rating}</p>
    <Link className="cinema-button" href={`/quick-add?title=${mediaId}`}>Log activity or edit rating</Link>
  </div>;
}
