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

/** One row of the Tree graph: where its node sits and which family lines cross it. */
export interface GraphRow<T> {
  readonly thread: T;
  /** The node's lane: 0 for a top thread, one more per parent above it. */
  readonly depth: number;
  /** The family's colour, counted over the families that have children. */
  readonly family: number;
  /** Lanes whose line runs through the whole row: a parent with more children below. */
  readonly through: ReadonlyArray<number>;
  /** The parent's lane the curve into this node leaves from, if it has a parent. */
  readonly from: number | null;
  /** Whether a line runs from the node down to its first child. */
  readonly down: boolean;
}

/** Lays the top threads and their children out top to bottom, each child right under its parent. */
export function graphRows<T extends { readonly id: string }>(
  top: ReadonlyArray<T>,
  childrenOf: ReadonlyMap<string, ReadonlyArray<T>>,
): ReadonlyArray<GraphRow<T>> {
  const rows: GraphRow<T>[] = [];
  let familyCount = 0;
  const walk = (
    thread: T,
    depth: number,
    through: ReadonlyArray<number>,
    from: number | null,
    family: number,
  ) => {
    const children = childrenOf.get(thread.id) ?? [];
    rows.push({ thread, depth, family, through, from, down: children.length > 0 });
    children.forEach((child, index) =>
      walk(
        child,
        depth + 1,
        index < children.length - 1 ? [...through, depth] : through,
        depth,
        family,
      ),
    );
  };
  for (const thread of top) {
    const hasChildren = (childrenOf.get(thread.id) ?? []).length > 0;
    walk(thread, 0, [], null, hasChildren ? familyCount++ : -1);
  }
  return rows;
}
