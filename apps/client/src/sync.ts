/**
 * Keeps one entry per id in `entries` in step with `items`: creates entries for new ids, updates every entry,
 * and disposes the entries whose id has gone.
 */
export function syncById<T extends { readonly id: number }, E>(
  entries: Map<number, E>,
  items: readonly T[],
  create: (item: T) => E,
  update: (entry: E, item: T) => void,
  dispose: (entry: E) => void,
): void {
  const seen = new Set<number>();
  for (const item of items) {
    seen.add(item.id);
    let entry = entries.get(item.id);
    if (entry === undefined) {
      entry = create(item);
      entries.set(item.id, entry);
    }
    update(entry, item);
  }
  for (const [id, entry] of entries) {
    if (seen.has(id)) continue;
    dispose(entry);
    entries.delete(id);
  }
}
