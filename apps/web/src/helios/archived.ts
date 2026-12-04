import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ContextMenuItem, ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import type { ThreadActionMenuId } from "~/components/threadActionMenu.logic";
import { m, type MessageResolver } from "~/i18n/messages";
import { isOrchestrator } from "./orchestratorLock";

/**
 * Helios's one Archived state: T3 Code's settle, which idle and merged threads also get on their
 * own, or its archive. Helios archives by settling, which keeps the thread loaded, so Cmd-K finds
 * it and its chat opens (read-only until unarchived).
 */
export const isArchived = (
  thread: Pick<EnvironmentThreadShell, "archivedAt" | "settledAt" | "settledOverride" | "source">,
) =>
  !isOrchestrator(thread) &&
  (thread.archivedAt !== null ||
    thread.settledOverride === "settled" ||
    (thread.settledAt !== null && thread.settledOverride !== "active"));

type ArchivableThread = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "archivedAt" | "settledAt" | "settledOverride"
>;

/** Undoes whichever of T3 Code's two states put the thread in Archived. */
export async function unarchive(
  actions: {
    readonly unarchiveThread: (target: ScopedThreadRef) => Promise<unknown>;
    readonly unsettleThread: (target: ScopedThreadRef) => Promise<unknown>;
  },
  thread: ArchivableThread,
) {
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  if (thread.archivedAt !== null) await actions.unarchiveThread(ref);
  if (thread.settledAt !== null || thread.settledOverride === "settled") {
    await actions.unsettleThread(ref);
  }
}

/**
 * The thread menu's Settle and Archive become one Archive (or Unarchive), where Archive was, and
 * auto-settle reads as auto-archive.
 */
export function oneArchiveItem(
  items: ReadonlyArray<ContextMenuItem<ThreadActionMenuId>>,
  resolve: MessageResolver = m,
): ReadonlyArray<ContextMenuItem<ThreadActionMenuId>> {
  const settle = items.find((item) => item.id === "settle" || item.id === "unsettle");
  if (settle === undefined) return items;
  return items.flatMap((item) => {
    if (item === settle) return [];
    if (item.id === "auto-settle") return [{ ...item, label: resolve(msg("Auto-archive")) }];
    if (item.id !== "archive") return [item];
    const { disabled: _running, ...rest } = item;
    return [
      {
        ...rest,
        id: settle.id,
        label:
          settle.id === "settle"
            ? resolve(msg("Archive thread"))
            : resolve(msg("Unarchive thread")),
        ...(settle.disabled ? { disabled: true } : {}),
      },
    ];
  });
}
