import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { isOrchestrator } from "./orchestratorLock";

/**
 * Settled is the everyday "not now": T3 Code's settle, by hand or on its own after days without
 * activity or when the thread's PR merges. Settled threads fold away at the bottom of Threads and
 * of Cmd-K, and any new activity brings them back.
 */
export const isSettled = (
  thread: Pick<EnvironmentThreadShell, "archivedAt" | "settledAt" | "settledOverride" | "source">,
) =>
  !isOrchestrator(thread) &&
  thread.archivedAt === null &&
  (thread.settledOverride === "settled" ||
    (thread.settledAt !== null && thread.settledOverride !== "active"));

/** Archived is the rare, permanent one: out of sight, and read-only until unarchived. */
export const isArchived = (thread: Pick<EnvironmentThreadShell, "archivedAt" | "source">) =>
  !isOrchestrator(thread) && thread.archivedAt !== null;
