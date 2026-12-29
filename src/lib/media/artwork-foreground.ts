export async function foregroundArtworkLookup<T>(input: {
  reconcile: () => Promise<unknown>;
  lookup: () => Promise<T | null>;
  acquire: () => Promise<T | null>;
}) {
  void input.reconcile().catch(() => {});
  const cached = await input.lookup();
  return cached ?? input.acquire();
}
