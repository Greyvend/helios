import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";

import { readThreadShell } from "~/state/entities";

/** The one thread Helios treats as the orchestrator. The orchestrator tags itself on first run. */
export const ORCHESTRATOR_TAG = "helios:orchestrator";

// Kept free of Helios UI imports, and of assumptions about the shell: thread action hooks and
// their tests (which stub partial shells) load this file.
export const isOrchestrator = (thread: Pick<EnvironmentThreadShell, "source">) =>
  (thread.source as Partial<EnvironmentThreadShell["source"]> | undefined)?.tags?.includes(
    ORCHESTRATOR_TAG,
  ) === true;

/** The orchestrator is Home, not a thread Serge manages: it has no title, menu or project. */
export const isLockedThread = (ref: ScopedThreadRef | null) => {
  const thread = ref === null ? null : readThreadShell(ref);
  return thread !== null && isOrchestrator(thread);
};

/** The window is titled after the open thread, except Home, which is just the app. */
export const windowThreadTitle = (thread: EnvironmentThreadShell | null) =>
  thread === null || isOrchestrator(thread) ? null : thread.title;

const LOCKED_ACTIONS = new Set([
  "archiveThread",
  "deleteThread",
  "confirmAndDeleteThread",
  "settleThread",
  "snoozeThread",
  "pinThread",
  "unpinThread",
  "confirmAndUnpinThread",
  "reorderPinnedThread",
  "reorderActiveThread",
  "setThreadAutoSettle",
  "turnThreadIntoProject",
]);

/**
 * Thread actions that do nothing to the orchestrator, whichever menu, shortcut or palette row
 * asks. Its stored project and folder stay: scheduled jobs and its CLAUDE.md depend on them.
 */
export function lockOrchestrator<Actions extends object>(actions: Actions): Actions {
  return Object.fromEntries(
    Object.entries(actions).map(([name, action]) => [
      name,
      LOCKED_ACTIONS.has(name) && typeof action === "function"
        ? (target: ScopedThreadRef, ...rest: Array<unknown>) =>
            isLockedThread(target)
              ? Promise.resolve(AsyncResult.success(undefined))
              : action(target, ...rest)
        : action,
    ]),
  ) as Actions;
}
