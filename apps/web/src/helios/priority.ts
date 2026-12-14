import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import { useEffect, useSyncExternalStore } from "react";

import { useAtomCommand } from "~/state/use-atom-command";
import { heliosDispatch, heliosTicketPriorities, newCommandId } from "./state";

const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
export type Priority = (typeof PRIORITIES)[number];

const TAG_PREFIX = "priority:";

/** The priority Serge or an agent set on the thread (`priority:<level>`); it wins over Linear's. */
export function ownPriority(thread: EnvironmentThreadShell): Priority | null {
  const tag = (thread.source.tags ?? []).find((value) => value.startsWith(TAG_PREFIX));
  const level = tag?.slice(TAG_PREFIX.length);
  return PRIORITIES.find((priority) => priority === level) ?? null;
}

// Linear numbers its priorities 0 (none), 1 (urgent) … 4 (low).
const LINEAR: ReadonlyArray<Priority> = ["none", "urgent", "high", "medium", "low"];

const TTL_MS = 5 * 60_000;
const known = new Map<string, { readonly priority: Priority | null; readonly at: number }>();
const listeners = new Set<() => void>();
let version = 0;
const inFlight = new Set<string>();
const queued = new Map<EnvironmentId, Set<string>>();
let flushing: ReturnType<typeof setTimeout> | null = null;

const store = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  snapshot: () => version,
};

type Fetch = (
  environmentId: EnvironmentId,
  ids: ReadonlyArray<string>,
) => Promise<Readonly<Record<string, number>> | null>;

/** Rows ask in the same tick, so the Threads page reads all its tickets in one request. */
function request(environmentId: EnvironmentId, id: string, fetch: Fetch) {
  const cached = known.get(id);
  if (inFlight.has(id) || (cached !== undefined && Date.now() - cached.at < TTL_MS)) return;
  inFlight.add(id);
  const ids = queued.get(environmentId) ?? new Set();
  ids.add(id);
  queued.set(environmentId, ids);
  flushing ??= setTimeout(() => {
    flushing = null;
    const batches = [...queued];
    queued.clear();
    for (const [environment, set] of batches) {
      const all = [...set];
      for (let start = 0; start < all.length; start += 100) {
        const chunk = all.slice(start, start + 100);
        void fetch(environment, chunk).then((found) => {
          for (const ticket of chunk) inFlight.delete(ticket);
          if (found === null) return;
          const at = Date.now();
          for (const ticket of chunk) {
            const value = found[ticket];
            known.set(ticket, {
              priority: value === undefined ? null : (LINEAR[value] ?? null),
              at,
            });
          }
          version += 1;
          for (const listener of listeners) listener();
        });
      }
    }
  }, 0);
}

/** A thread's priority: its own, else its Linear ticket's, else none. */
export function useThreadPriority(
  thread: EnvironmentThreadShell,
  ticketId: string | null,
): { readonly priority: Priority; readonly fromLinear: boolean } {
  const getPriorities = useAtomCommand(heliosTicketPriorities, { reportFailure: false });
  useSyncExternalStore(store.subscribe, store.snapshot);
  const own = ownPriority(thread);
  const environmentId = thread.environmentId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the ticket's priority from Linear through the server
  useEffect(() => {
    if (own !== null || ticketId === null) return;
    request(environmentId, ticketId, async (environment, ids) => {
      const result = await getPriorities({ environmentId: environment, input: { ids } });
      return result._tag === "Success" ? result.value.priorities : null;
    });
  }, [own, ticketId, environmentId, getPriorities]);
  if (own !== null) return { priority: own, fromLinear: false };
  const linear = ticketId === null ? null : (known.get(ticketId)?.priority ?? null);
  return { priority: linear ?? "none", fromLinear: linear !== null };
}

/** Sets the thread's own priority, or clears it (null) so Linear's shows again. */
export function useSetThreadPriority() {
  const dispatch = useAtomCommand(heliosDispatch, { label: "helios thread priority" });
  return async (thread: EnvironmentThreadShell, priority: Priority | null) => {
    const setTag = (tag: string, tagged: boolean) =>
      dispatch({
        environmentId: thread.environmentId,
        input: {
          type: "thread.tag.set",
          commandId: newCommandId(),
          threadId: thread.id,
          tag,
          tagged,
        },
      });
    for (const tag of thread.source.tags ?? []) {
      if (tag.startsWith(TAG_PREFIX) && tag !== `${TAG_PREFIX}${priority}`)
        await setTag(tag, false);
    }
    if (priority !== null) await setTag(`${TAG_PREFIX}${priority}`, true);
  };
}
