import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";

/** A thread open as a tab above the main view. Pinned tabs sit first and ask before closing. */
export interface Tab {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly pinned: boolean;
}

const STORAGE_KEY = "helios.tabs.v1";

export const tabKey = (ref: { readonly environmentId: string; readonly threadId: string }) =>
  `${ref.environmentId}:${ref.threadId}`;

function load(): ReadonlyArray<Tab> {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as unknown;
    return Array.isArray(parsed) ? (parsed as ReadonlyArray<Tab>) : [];
  } catch {
    return [];
  }
}

let tabs: ReadonlyArray<Tab> = typeof localStorage === "undefined" ? [] : load();
const listeners = new Set<() => void>();

function set(next: ReadonlyArray<Tab>) {
  if (next === tabs) return;
  tabs = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
  } catch {
    // Storage can be off; the tabs still hold for this session.
  }
  for (const listener of listeners) listener();
}

export const tabStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  snapshot: () => tabs,
};

/** Adds `ref` as the last tab, unless it already has one. */
export const withTab = (list: ReadonlyArray<Tab>, ref: ScopedThreadRef): ReadonlyArray<Tab> =>
  list.some((tab) => tabKey(tab) === tabKey(ref))
    ? list
    : [...list, { environmentId: ref.environmentId, threadId: ref.threadId, pinned: false }];

/** Pinning moves a tab to the end of the pinned ones; unpinning, to the start of the rest. */
export function withPinToggled(list: ReadonlyArray<Tab>, key: string): ReadonlyArray<Tab> {
  const tab = list.find((item) => tabKey(item) === key);
  if (tab === undefined) return list;
  const others = list.filter((item) => item !== tab);
  const pinnedCount = others.filter((item) => item.pinned).length;
  const next = { ...tab, pinned: !tab.pinned };
  return [...others.slice(0, pinnedCount), next, ...others.slice(pinnedCount)];
}

/** Moves a tab to `index`, kept inside its own group: pinned tabs stay before the rest. */
export function withMoved(list: ReadonlyArray<Tab>, key: string, index: number) {
  const from = list.findIndex((tab) => tabKey(tab) === key);
  if (from === -1) return list;
  const tab = list[from]!;
  const pinnedCount = list.filter((item) => item.pinned).length;
  const [low, high] = tab.pinned ? [0, pinnedCount - 1] : [pinnedCount, list.length - 1];
  const to = Math.max(low, Math.min(index, high));
  if (to === from) return list;
  const next = [...list];
  next.splice(from, 1);
  next.splice(to, 0, tab);
  return next;
}

/** The tab to show once `key` closes: the one after it, else the one before. */
export function neighborOf(list: ReadonlyArray<Tab>, key: string): Tab | null {
  const at = list.findIndex((tab) => tabKey(tab) === key);
  if (at === -1) return null;
  return list[at + 1] ?? list[at - 1] ?? null;
}

/** Closes the unpinned tabs after `key`. */
export function withRightClosed(list: ReadonlyArray<Tab>, key: string): ReadonlyArray<Tab> {
  const at = list.findIndex((tab) => tabKey(tab) === key);
  if (at === -1) return list;
  const next = list.filter((tab, index) => index <= at || tab.pinned);
  return next.length === list.length ? list : next;
}

/** Cmd+1…8 pick that tab; Cmd+9 picks the last, as in browsers. */
export const tabAtJump = <T>(list: ReadonlyArray<T>, index: number): T | undefined =>
  index >= 8 ? list.at(-1) : list[index];

export const openTab = (ref: ScopedThreadRef) => set(withTab(tabs, ref));
export const closeTab = (key: string) => set(tabs.filter((tab) => tabKey(tab) !== key));
export const closeOtherTabs = (key: string) =>
  set(tabs.filter((tab) => tabKey(tab) === key || tab.pinned));
export const togglePinTab = (key: string) => set(withPinToggled(tabs, key));
export const moveTab = (key: string, index: number) => set(withMoved(tabs, key, index));
export const closeTabsToRight = (key: string) => set(withRightClosed(tabs, key));
