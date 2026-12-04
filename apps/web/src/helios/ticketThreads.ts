import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { heliosTicketLinkKey, linearIssueUrl, ticketIds } from "@t3tools/contracts";

import { isOrchestrator, isSettled, isSystemThread, threadTickets } from "./state";

/**
 * Every thread a `helios://ticket/<key>` link can open, newest first: live, settled and archived
 * alike. Side chats, subagents, scheduled jobs and the orchestrator belong to other threads.
 */
export function ticketThreads(
  key: string,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  firstMessageTickets: Readonly<Record<string, ReadonlyArray<string>>>,
): ReadonlyArray<EnvironmentThreadShell> {
  const seen = new Set<string>();
  return threads
    .filter((thread) => {
      if (seen.has(thread.id) || thread.deletedAt !== null) return false;
      seen.add(thread.id);
      return (
        thread.lineage.sideChat !== true &&
        thread.lineage.relationshipToParent !== "subagent" &&
        !isSystemThread(thread) &&
        !isOrchestrator(thread) &&
        // The link names its ticket, so a lower-case id in the title counts too.
        (ticketIds(thread.title, { anyCase: true }).includes(key) ||
          threadTickets(thread, firstMessageTickets[thread.id]).some((ticket) => ticket.id === key))
      );
    })
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export type TicketThreadState = "archived" | "settled" | "active";

export const ticketThreadState = (thread: EnvironmentThreadShell): TicketThreadState =>
  thread.archivedAt !== null ? "archived" : isSettled(thread) ? "settled" : "active";

/** What Home's composer holds when Serge starts a thread for a ticket from its link. */
export const startTicketThreadBrief = (key: string) =>
  [
    `Start a thread for ${key} (${linearIssueUrl(key)}).`,
    "In it: read the ticket and all its comments first, then the repo's notes and CLAUDE.md, and propose the next step.",
    "Post, comment, send or change nothing anywhere without my words.",
  ].join("\n");

/** The in-app page a `helios://ticket/<key>` link opens, or null for any other link. */
export const heliosLinkAppPath = (url: string) => {
  const key = heliosTicketLinkKey(url);
  return key === null ? null : `/ticket/${encodeURIComponent(key)}`;
};
