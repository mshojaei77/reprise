import 'server-only';

import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { projectInteractions } from './interaction-state';
import { interactionEvents, interactionState, profiles } from './schema';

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

    const history = await tx.select().from(interactionEvents).where(and(
      eq(interactionEvents.profileId, profileId),
      eq(interactionEvents.mediaId, input.mediaId),
    )).orderBy(asc(interactionEvents.sequence));
    if (revertsEventId) {
      const target = history.find((event) => event.id === revertsEventId);
      if (!target || target.kind === 'interaction_reverted') throw new Error('Invalid undo target');
    }

    const [event] = await tx.insert(interactionEvents)
      .values({ ...input, profileId, context, revertsEventId }).returning();
    const state = projectInteractions([...history, event]);
    await tx.insert(interactionState).values({ profileId, mediaId: input.mediaId, ...state })
      .onConflictDoUpdate({ target: [interactionState.profileId, interactionState.mediaId], set: state });
    saved.push(event);
  }
  return saved;
}
