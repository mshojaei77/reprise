import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getDatabase } from '@/lib/db/connection';
import { appendInteraction } from '@/lib/db/interactions';
import { interactionState } from '@/lib/db/schema';
import { activeProfile } from '@/lib/local-session';

const ACTIONS = [
  ['watch_started', 'Started'], ['watch_completed', 'Finished'], ['rewatch_completed', 'Rewatched'],
  ['watch_abandoned', 'Abandoned'], ['liked', 'Liked'], ['favorite_added', 'Loved'],
  ['like_removed', 'Clear liked'], ['favorite_removed', 'Clear loved'],
  ['rewatch_intent_submitted', 'Would rewatch'], ['would_recommend', 'Would recommend'],
  ['rewatch_intent_removed', 'Clear rewatch intent'], ['recommendation_intent_removed', 'Clear recommend intent'],
  ['watchlist_added', 'Add to watchlist'], ['not_interested', 'Not interested'],
  ['watchlist_removed', 'Remove from watchlist'], ['interest_restored', 'Clear not interested'],
  ['item_hidden', 'Hide from recommendations'], ['item_unhidden', 'Unhide from recommendations'],
  ['rating_submitted', 'Save rating'], ['rating_removed', 'Clear rating'],
] as const;
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export async function Tracking({ mediaId }: { mediaId: string }) {
  const profileId = await activeProfile();
  const db = getDatabase();
  if (!profileId || !db) return <Link href="/profile" className="underline">Sign in to track this title</Link>;

  const [state] = await db.select().from(interactionState).where(and(
    eq(interactionState.profileId, profileId), eq(interactionState.mediaId, mediaId),
  ));

  async function track(form: FormData) {
    'use server';
    const owner = await activeProfile();
    const database = getDatabase();
    if (!database || !owner) redirect('/profile');
    const kind = ACTIONS.find(([action]) => action === form.get('kind'))?.[0];
    const idempotencyKey = form.get('key');
    const timestamp = form.get('timestamp');
    const ratingInput = form.get('rating');
    const rating = typeof ratingInput === 'string' && ratingInput.trim() ? Number(ratingInput) : NaN;
    if (!kind || typeof idempotencyKey !== 'string' || !UUID.test(idempotencyKey) || typeof timestamp !== 'string') return;
    const occurredAt = new Date(timestamp);
    if (!Number.isFinite(occurredAt.getTime()) || occurredAt.getTime() > Date.now()) return;
    if (kind === 'rating_submitted' && (!Number.isInteger(rating) || rating < 1 || rating > 10)) return;
    await appendInteraction(database, owner, {
      mediaId, kind, idempotencyKey, occurredAt, source: 'catalog',
      context: kind === 'rating_submitted' ? { rating } : {},
    });
    revalidatePath(`/catalog/${mediaId}`);
    revalidatePath('/rewatches');
    revalidatePath('/taste');
  }

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Track this title</h2>
      {state && <p>{state.watchCount} completed · {state.rewatchCount} rewatches{state.rating !== null && ` · ${state.rating}/10`}</p>}
      <form action={track} className="cinema-form" data-track-title><div className="cinema-filters">
        <input type="hidden" name="key" value={randomUUID()} />
        <input type="hidden" name="timestamp" value={new Date().toISOString()} />
        <label className="grid gap-1">
          Action
          <select name="kind">
            {ACTIONS.map(([action, label]) => <option key={action} value={action}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1">
          Rating (for Save rating)
          <input type="number" name="rating" min={1} max={10} defaultValue={state?.rating ?? undefined} />
        </label>
        <button type="submit" className="cinema-button">Save</button>
      </div></form>
    </section>
  );
}
