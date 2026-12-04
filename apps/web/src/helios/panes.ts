import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";

/** A thread open beside the main view. `grow` is its width against the main view's 1. */
export interface Pane {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly grow: number;
}

export interface PaneLayout {
  readonly panes: ReadonlyArray<Pane>;
  /** The pane with focus, by key; null is the main view. */
  readonly focused: string | null;
}

const STORAGE_KEY = "helios.panes.v1";
const EMPTY: PaneLayout = { panes: [], focused: null };

export const paneKey = (ref: { readonly environmentId: string; readonly threadId: string }) =>
  `${ref.environmentId}:${ref.threadId}`;

function load(): PaneLayout {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as PaneLayout | null;
    return parsed !== null && Array.isArray(parsed.panes) ? parsed : EMPTY;
  } catch {
    return EMPTY;
  }
}

let layout: PaneLayout = typeof localStorage === "undefined" ? EMPTY : load();
const listeners = new Set<() => void>();

function set(next: PaneLayout) {
  if (next === layout) return;
  layout = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Storage can be off; the panes still hold for this session.
  }
  for (const listener of listeners) listener();
}

export const paneStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  snapshot: () => layout,
};

export function isPaneOpen(environmentId: string, threadId: string) {
  return layout.panes.some(
    (pane) => pane.environmentId === environmentId && pane.threadId === threadId,
  );
}

/** Opens `ref` beside the main view, or focuses its pane when it already has one. */
export function openPane(ref: ScopedThreadRef) {
  const key = paneKey(ref);
  if (isPaneOpen(ref.environmentId, ref.threadId)) return set({ ...layout, focused: key });
  const pane = { environmentId: ref.environmentId, threadId: ref.threadId, grow: 1 };
  set({ panes: [...layout.panes, pane], focused: key });
}

export function closePane(key: string) {
  if (!layout.panes.some((pane) => paneKey(pane) === key)) return;
  const panes = layout.panes.filter((pane) => paneKey(pane) !== key);
  set({ panes, focused: layout.focused === key ? null : layout.focused });
}

export function focusPane(key: string | null) {
  if (layout.focused !== key) set({ ...layout, focused: key });
}

/** Moves the pane `key` to `index` among the panes. */
export function movePane(key: string, index: number) {
  const from = layout.panes.findIndex((pane) => paneKey(pane) === key);
  if (from === -1 || from === index) return;
  const panes = [...layout.panes];
  const [pane] = panes.splice(from, 1);
  panes.splice(Math.max(0, Math.min(index, panes.length)), 0, pane!);
  set({ ...layout, panes });
}

export function setPaneGrow(grows: ReadonlyMap<string, number>) {
  set({
    ...layout,
    panes: layout.panes.map((pane) => {
      const grow = grows.get(paneKey(pane));
      return grow === undefined ? pane : { ...pane, grow: Math.max(0.1, grow) };
    }),
  });
}

const pendingRuns = new Map<string, string>();

/** A shell command a pane's Run hands to the main view, which runs it once it shows the thread. */
export function queuePaneRun(ref: ScopedThreadRef, command: string) {
  pendingRuns.set(paneKey(ref), command);
}

export function takePaneRun(ref: ScopedThreadRef): string | undefined {
  const key = paneKey(ref);
  const command = pendingRuns.get(key);
  pendingRuns.delete(key);
  return command;
}

/** Cmd-click (Ctrl-click off macOS) opens a thread in a pane instead of following the link. */
export function openPaneOnModifierClick(
  event: {
    readonly button: number;
    readonly metaKey: boolean;
    readonly ctrlKey: boolean;
    readonly preventDefault: () => void;
  },
  ref: ScopedThreadRef,
): boolean {
  const mod = navigator.platform.startsWith("Mac") ? event.metaKey : event.ctrlKey;
  if (event.button !== 0 || !mod) return false;
  event.preventDefault();
  openPane(ref);
  return true;
}
