import 'server-only';

import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { projectInteractions } from './interaction-state';
import { assertValidInteractionMutation } from './interaction-invariants';
import { interactionEvents, interactionState, media, profiles } from './schema';

type InteractionInput = Pick<typeof interactionEvents.$inferInsert,
  'mediaId' | 'kind' | 'occurredAt' | 'source' | 'context' | 'idempotencyKey' | 'revertsEventId'
>;
type InteractionDatabase = NodePgDatabase<Record<string, unknown>>;
type InteractionTransaction = Parameters<Parameters<InteractionDatabase['transaction']>[0]>[0];

/** Callers must derive profileId from an authorized profile, never from the payload. */
export async function appendInteraction(
  db: NodePgDatabase<Record<string, unknown>>,
  profileId: string,
  input: InteractionInput,
) {
  const [event] = await appendInteractions(db, profileId, [input]);
  return event;
}

export async function appendInteractions(
  db: InteractionDatabase,
  profileId: string,
  inputs: InteractionInput[],
) {
  return db.transaction(tx => appendInteractionsInTransaction(tx, profileId, inputs));
}

export async function appendInteractionsInTransaction(
  tx: InteractionTransaction,
  profileId: string,
  inputs: InteractionInput[],
) {
  // Serialize writes per profile so the ledger and projection commit together.
  const [profile] = await tx.select({ id: profiles.id }).from(profiles)
    .where(eq(profiles.id, profileId)).for('update');
  if (!profile) throw new Error('Profile not found');
  const saved: (typeof interactionEvents.$inferSelect)[] = [];
  const histories = new Map<string, (typeof interactionEvents.$inferSelect)[]>();
  const priorHistories = new Map<string, (typeof interactionEvents.$inferSelect)[]>();
  const newByMedia = new Map<string, (typeof interactionEvents.$inferSelect)[]>();

  for (const { context = {}, revertsEventId = null, ...input } of inputs) {
    const [existing] = await tx.select().from(interactionEvents).where(and(
      eq(interactionEvents.profileId, profileId),
      eq(interactionEvents.idempotencyKey, input.idempotencyKey),
    ));
    if (existing) {
      const { mediaId, kind, occurredAt, source, idempotencyKey } = existing;
      if (!isDeepStrictEqual(
          { mediaId, kind, occurredAt, source, idempotencyKey, context: existing.context, revertsEventId: existing.revertsEventId },
          { ...input, context, revertsEventId },
      )) throw new Error('Idempotency key already used for a different interaction');
      saved.push(existing);
      continue;
    }

    let history = histories.get(input.mediaId);
    if (!history) {
      history = await tx.select().from(interactionEvents).where(and(
        eq(interactionEvents.profileId, profileId),
        eq(interactionEvents.mediaId, input.mediaId),
      )).orderBy(asc(interactionEvents.sequence));
      histories.set(input.mediaId, history);
      priorHistories.set(input.mediaId, [...history]);
    }
    if (revertsEventId) {
      const target = history.find((event) => event.id === revertsEventId);
      if (!target || target.kind === 'interaction_reverted') throw new Error('Invalid undo target');
    }

    const [event] = await tx.insert(interactionEvents)
      .values({ ...input, profileId, context, revertsEventId }).returning();
    history.push(event);
    newByMedia.set(input.mediaId, [...(newByMedia.get(input.mediaId) ?? []), event]);
    saved.push(event);
  }

  for (const [mediaId, events] of newByMedia) {
    const [title] = await tx.select({ kind: media.kind }).from(media).where(eq(media.id, mediaId)).limit(1);
    if (!title) throw new Error('Title not found');
    const previous = projectInteractions(priorHistories.get(mediaId) ?? []);
    const projected = projectInteractions(histories.get(mediaId) ?? []);
    assertValidInteractionMutation(title.kind, previous, projected, events.map(event => event.kind));
    await tx.insert(interactionState).values({ profileId, mediaId, ...projected })
      .onConflictDoUpdate({ target: [interactionState.profileId, interactionState.mediaId], set: projected });
  }
  return saved;
}
