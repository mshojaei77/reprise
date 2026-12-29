import Link from 'next/link';
import { and, cosineDistance, eq, ne, notExists, or, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { interactionState, media, mediaEmbeddings } from '@/lib/db/schema';
import { activeProfile } from '@/lib/local-session';
import { EMBEDDING_REVISION } from '@/lib/recommender-model';
import { Panel } from '@/components/cinema/ui';

export async function SemanticNeighbors({ mediaId }: { mediaId: string }) {
  const db = getDatabase();
  if (!db) return null;
  const currentText = sql`left(concat_ws(E'\\n', ${media.title}, nullif(${media.overview}, '')), 4000)`;
  const [seed] = await db.select({ embedding: mediaEmbeddings.embedding })
    .from(mediaEmbeddings).innerJoin(media, eq(media.id, mediaEmbeddings.mediaId))
    .where(and(
      eq(mediaEmbeddings.mediaId, mediaId), eq(mediaEmbeddings.modelRevision, EMBEDDING_REVISION),
      eq(mediaEmbeddings.sourceText, currentText),
    ));
  if (!seed) return <Panel title="Similar plots"><p>This title does not have an indexed plot yet.</p></Panel>;

  const distance = cosineDistance(mediaEmbeddings.embedding, seed.embedding);
  const profile = await activeProfile();
  const candidates = await db.select({ id: media.id, title: media.title, similarity: sql<number>`1 - (${distance})` })
    .from(mediaEmbeddings).innerJoin(media, eq(media.id, mediaEmbeddings.mediaId))
    .where(and(
      ne(mediaEmbeddings.mediaId, mediaId), eq(mediaEmbeddings.modelRevision, EMBEDDING_REVISION),
      eq(mediaEmbeddings.sourceText, currentText),
      profile ? notExists(db.select({ mediaId: interactionState.mediaId }).from(interactionState).where(and(
        eq(interactionState.profileId, profile), eq(interactionState.mediaId, media.id),
        or(eq(interactionState.hidden, true), eq(interactionState.notInterested, true)),
      ))) : undefined,
    )).orderBy(distance, media.id).limit(6);

  if (!candidates.length) return <Panel title="Similar plots"><p>No visible matches among indexed titles.</p></Panel>;
  return (
    <Panel title="Similar plots">
      <ul className="space-y-2">
        {candidates.map(candidate => (
          <li key={candidate.id}>
            <Link href={`/catalog/${candidate.id}`} prefetch={false} className="underline">{candidate.title}</Link>
            <span className="ml-2 text-sm text-gray-300">Plot cosine similarity: {candidate.similarity.toFixed(2)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
