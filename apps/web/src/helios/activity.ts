import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { HELIOS_ORCHESTRATOR_TAG, HELIOS_PROJECT_HOME_TAG } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

export type ActivityKind = "completed" | "input" | "approval" | "failed" | "limited" | "rebuilt";

/** One notification. It stays in the Activity Center after its toast closes. */
export interface Activity {
  /** Repeats of one event (same thread, run and status) share it, so they record once. */
  readonly id: string;
  readonly kind: ActivityKind;
  readonly title: string;
  readonly detail: string;
  readonly at: number;
  readonly environmentId?: string;
  readonly threadId?: string;
  readonly read: boolean;
}

const STORAGE_KEY = "helios.activity.v1";
const KEPT = 200;

function load(): ReadonlyArray<Activity> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as Array<Activity>) : [];
  } catch {
    return [];
  }
}

let entries: ReadonlyArray<Activity> = typeof localStorage === "undefined" ? [] : load();
const listeners = new Set<() => void>();
function changed(persist: boolean) {
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Storage can be off; the list still holds for this session.
    }
  }
  for (const listener of listeners) listener();
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    entries = load();
    changed(false);
  });
}

export const activityStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  snapshot: () => entries,
};

export function recordActivity(event: Omit<Activity, "at" | "read">, read = false) {
  if (entries.some((entry) => entry.id === event.id)) return;
  entries = [{ ...event, at: Date.now(), read }, ...entries].slice(0, KEPT);
  changed(true);
}

export function markActivityRead(id?: string) {
  entries = entries.map((entry) =>
    entry.read || (id !== undefined && entry.id !== id) ? entry : { ...entry, read: true },
  );
  changed(true);
}

export function clearActivity() {
  entries = [];
  changed(true);
}

/**
 * Records a thread's notification and says whether to go on and show it. Scheduled jobs' threads
 * report only failures, or the inbox scan alone would notify every five minutes.
 */
export function recordThreadActivity(input: {
  readonly environmentId: string;
  readonly thread: EnvironmentThreadShell;
  readonly kind: "completion" | "input";
  readonly status: string;
  readonly title: string;
  readonly viewing: boolean;
}): boolean {
  const { environmentId, thread, kind, status } = input;
  const tags = thread.source?.tags ?? [];
  if (tags.includes("helios:system") && status !== "failed") return false;
  const mainChat = tags.includes(HELIOS_ORCHESTRATOR_TAG) || tags.includes(HELIOS_PROJECT_HOME_TAG);
  const activityKind: ActivityKind =
    kind === "completion"
      ? "completed"
      : status === "approval" || status === "failed" || status === "limited"
        ? status
        : "input";
  recordActivity(
    {
      id: `${environmentId}:${thread.id}:${thread.latestRun?.runId ?? ""}:${activityKind}`,
      kind: activityKind,
      title: input.title,
      detail: thread.title,
      environmentId,
      threadId: thread.id,
    },
    input.viewing,
  );
  // Home and a project's main chat light their icon when a turn ends, instead of a toast.
  return !(mainChat && kind === "completion");
}

/** A thread's notifications Serge has not seen yet: its main-chat icon glows while any remain. */
const hasUnreadActivity = (entries: ReadonlyArray<Activity>, threadId: string) =>
  entries.some((entry) => !entry.read && entry.threadId === threadId);

export function useUnreadActivity(threadId: string | null) {
  const list = useSyncExternalStore(activityStore.subscribe, activityStore.snapshot);
  return threadId !== null && hasUnreadActivity(list, threadId);
}

export function markThreadActivityRead(threadId: string) {
  if (!hasUnreadActivity(entries, threadId)) return;
  entries = entries.map((entry) =>
    entry.read || entry.threadId !== threadId ? entry : { ...entry, read: true },
  );
  changed(true);
}

/** Helios always shows in-app notifications; the Activity Center keeps them after they close. */
export const heliosNotificationSettings = <
  S extends { readonly inAppNotificationsEnabled: boolean },
>(
  settings: S,
): S => ({ ...settings, inAppNotificationsEnabled: true });

/** A thread toast closes after 5 seconds, unless the thread waits on an answer or approval. */
export const heliosToastTimeout = (kind: "input" | "completion", status: string): number =>
  kind === "input" && status !== "failed" && status !== "limited" ? 0 : 5000;
