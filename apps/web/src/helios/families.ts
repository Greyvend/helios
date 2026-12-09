/** A thread and the threads it started, as the Threads tree shows them. */
export interface Families<T> {
  /** Each listed thread's listed children, newest first. */
  readonly childrenOf: ReadonlyMap<string, ReadonlyArray<T>>;
  /** Threads that sit under a parent instead of at the top of their section. */
  readonly nested: ReadonlySet<string>;
}

/**
 * Groups the listed threads under their parents. A thread whose parent is not listed (Home, a
 * settled or archived one) stays at the top; a loop of parents breaks at the first repeat.
 */
export function families<T extends { readonly id: string; readonly updatedAt: string }>(
  listed: ReadonlyArray<T>,
  parentOf: (thread: T) => string | null,
): Families<T> {
  const byId = new Map(listed.map((thread) => [thread.id, thread]));
  const childrenOf = new Map<string, T[]>();
  const nested = new Set<string>();
  for (const thread of listed) {
    const parent = parentOf(thread);
    if (parent === null || parent === thread.id || !byId.has(parent)) continue;
    // A thread inside or under a loop of parents stays at the top.
    const seen = new Set([thread.id]);
    let up: string | null = parent;
    while (up !== null && byId.has(up) && !seen.has(up)) {
      seen.add(up);
      up = parentOf(byId.get(up)!);
    }
    if (up !== null && seen.has(up)) continue;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), thread]);
    nested.add(thread.id);
  }
  for (const [id, children] of childrenOf) {
    childrenOf.set(
      id,
      children.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );
  }
  return { childrenOf, nested };
}
