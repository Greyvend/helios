import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  CommandId,
  type EnvironmentId,
  type HeliosInboxItem,
  type HeliosInboxSnapshot,
  type HeliosRisk,
  HELIOS_PROJECT_HOME_TAG,
  linearIssueUrl,
  ORCHESTRATION_V2_WS_METHODS,
  ticketIds,
  WS_METHODS,
} from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";
import { randomUUID } from "../lib/utils";
import { isSettled } from "./settled";
import { isOrchestrator, ORCHESTRATOR_TAG } from "./orchestratorLock";

export { isOrchestrator, isSettled, ORCHESTRATOR_TAG };

export const newCommandId = () => CommandId.make(randomUUID());

export const heliosInboxLive = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "environment-data:helios:inbox",
  tag: WS_METHODS.heliosInboxSubscribe,
});

export const heliosInboxCreate = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:inbox-create",
  tag: WS_METHODS.heliosInboxCreate,
});

export const heliosInboxUpdate = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:inbox-update",
  tag: WS_METHODS.heliosInboxUpdate,
});

export const heliosInboxOpen = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:inbox-open",
  tag: WS_METHODS.heliosInboxOpen,
});

export const heliosThreadMove = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:thread-move",
  tag: WS_METHODS.heliosThreadMove,
});

export const heliosTerminalRunWatch = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:terminal-run-watch",
  tag: WS_METHODS.heliosTerminalRunWatch,
});

export const heliosAppUpdateApply = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:app-update-apply",
  tag: WS_METHODS.heliosAppUpdateApply,
});

/** Scanner, autopilot and other scheduled plumbing: shown under Schedules, not in Chats. */
const SYSTEM_TAG = "helios:system";

const threadTags = (thread: EnvironmentThreadShell): ReadonlyArray<string> =>
  thread.source.tags ?? [];

export const isSystemThread = (thread: EnvironmentThreadShell) =>
  threadTags(thread).includes(SYSTEM_TAG);

/**
 * The sidebar lists work threads only: the orchestrator is Home, and scheduled jobs' threads live
 * under Schedules. Both stay reachable by link.
 */
export const withoutHeliosThreads = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
  threads.filter((thread) => !isSystemThread(thread) && !isOrchestrator(thread));

/** Once Helios has its orchestrator, threads are listed on the Threads view, not in the sidebar. */
export const listsThreadsOnItsOwnView = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
  pickOrchestrator(threads) !== null;

const RISK_TAG_PREFIX = "risk:";

/** The inbox scan tags a thread `risk:<level>` while its decision waits on the user. */
export const threadRisk = (thread: EnvironmentThreadShell): HeliosRisk | null => {
  const level = threadTags(thread)
    .find((tag) => tag.startsWith(RISK_TAG_PREFIX))
    ?.slice(RISK_TAG_PREFIX.length);
  return level === "low" || level === "medium" || level === "high" ? level : null;
};

/** Background work: running on its own, nothing asked of the user. */
export const isWorking = (thread: EnvironmentThreadShell) =>
  thread.runtime?.status === "running" || thread.runtime?.status === "waiting";

/** The user's local day, as the check-in stores it. */
export const localDay = (at = new Date()) =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

export const isProjectHome = (thread: EnvironmentThreadShell) =>
  threadTags(thread).includes(HELIOS_PROJECT_HOME_TAG);

export interface ThreadTicket {
  readonly id: string;
  readonly url: string;
}

/** Every ticket a thread names, for search and ticket links: linked issues, then title, first message, branch. */
export const threadTickets = (
  thread: EnvironmentThreadShell,
  firstMessage: ReadonlyArray<string> = [],
): ReadonlyArray<ThreadTicket> => {
  const tickets = new Map<string, string>();
  for (const issue of thread.issues ?? []) {
    if (issue.tracker === "linear") tickets.set(issue.displayKey.toUpperCase(), issue.url);
  }
  const named = [
    ...ticketIds(thread.title),
    ...firstMessage,
    ...ticketIds(thread.branch, { anyCase: true }),
  ];
  for (const id of named) if (!tickets.has(id)) tickets.set(id, linearIssueUrl(id));
  return [...tickets].map(([id, url]) => ({ id, url }));
};

/**
 * The one ticket a thread is about. Agents link and briefs name related tickets too, so this takes
 * Serge's own link, then the branch, the title, the first message's first id, then the first agent link.
 */
export const topicTicket = (
  thread: EnvironmentThreadShell,
  firstMessage: ReadonlyArray<string> = [],
): ThreadTicket | null => {
  const linked = (thread.issues ?? [])
    .filter((issue) => issue.tracker === "linear")
    .toSorted((a, b) => a.linkedAt.localeCompare(b.linkedAt));
  const byHand = linked.find((issue) => issue.source === "manual");
  if (byHand !== undefined) return { id: byHand.displayKey.toUpperCase(), url: byHand.url };
  const named =
    ticketIds(thread.branch, { anyCase: true })[0] ?? ticketIds(thread.title)[0] ?? firstMessage[0];
  if (named !== undefined) {
    const issue = linked.find((link) => link.displayKey.toUpperCase() === named);
    return { id: named, url: issue?.url ?? linearIssueUrl(named) };
  }
  const first = linked[0];
  return first === undefined ? null : { id: first.displayKey.toUpperCase(), url: first.url };
};

const isLiveThread = (thread: EnvironmentThreadShell) =>
  thread.archivedAt === null && thread.deletedAt === null;

/**
 * Waits on the user: an approval, a question, or a failure they have neither opened nor settled.
 * Settling is how Serge says he has seen it.
 */
export const needsUser = (thread: EnvironmentThreadShell) =>
  thread.hasPendingApprovals ||
  thread.hasPendingUserInput ||
  (thread.latestRun?.status === "failed" &&
    !isSettled(thread) &&
    (thread.lastVisitedAt == null || thread.lastVisitedAt < thread.updatedAt));

export const workspaceThreads = (
  threads: ReadonlyArray<EnvironmentThreadShell>,
  environmentId: EnvironmentId | null,
  background?: Pick<HeliosInboxSnapshot, "scheduledThreadIds" | "importedThreadIds"> | null,
) => {
  const scheduled = new Set(background?.scheduledThreadIds);
  const imported = new Set(background?.importedThreadIds);
  return threads.filter((thread) => {
    if (!isLiveThread(thread) || isSystemThread(thread) || isOrchestrator(thread)) return false;
    if (thread.environmentId !== environmentId) return true;
    if (scheduled.has(thread.id)) return false;
    return (
      !imported.has(thread.id) ||
      thread.lastVisitedAt != null ||
      thread.latestRun !== null ||
      thread.pinnedAt !== null
    );
  });
};

/** A project's main chat: the oldest live thread in it tagged as such. */
export const pickProjectHome = (
  threads: ReadonlyArray<EnvironmentThreadShell>,
  projectId: string,
) =>
  threads
    .filter(
      (thread) => thread.projectId === projectId && isLiveThread(thread) && isProjectHome(thread),
    )
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null;

export const pickOrchestrator = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
  threads
    .filter((thread) => isLiveThread(thread) && isOrchestrator(thread))
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null;

export const heliosDispatch = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:dispatch",
  tag: ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
});

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });
const STEPS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 7],
  ["week", 4.35],
  ["month", 12],
];

/** "5 min. ago" in the user's locale; the words come from Intl, not a catalog. */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  let value = (Date.parse(iso) - now) / 1000;
  for (const [unit, size] of STEPS) {
    if (Math.abs(value) < size) return relative.format(Math.round(value), unit);
    value /= size;
  }
  return relative.format(Math.round(value), "year");
}

/** A row's age as Linear writes it: now, 5m, 2h, 3d, 4w, 2mo, 1y. */
export function shortAge(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const minutes = Math.max(0, (now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${Math.floor(minutes)}m`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.floor(hours)}h`;
  const days = hours / 24;
  if (days < 7) return `${Math.floor(days)}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

export const clockTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** A decision a Helios thread waits on: a pending question or approval, or the thread's ask. */
export const isThreadWork = (item: HeliosInboxItem) => item.source === "helios";

/** A live request is resolved through its thread. An Inbox action can't close it. */
export const canTriageInboxItem = (item: HeliosInboxItem) => !item.id.startsWith("helios:request:");

const ORDER_KEY = "helios:inbox-order";

/** Lower sorts first: tier, then newest. A dragged entry keeps the score its drop gave it. */
export const urgencyScore = (tier: number, at: string) => tier * 1e13 - (Date.parse(at) || 0);

export function readInboxOrder(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(ORDER_KEY) ?? "{}");
    return raw !== null && typeof raw === "object" ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Saves the dragged entry's score, dropping keys for entries that are gone. */
export function writeInboxOrder(order: Record<string, number>, liveKeys: ReadonlySet<string>) {
  const kept = Object.fromEntries(Object.entries(order).filter(([key]) => liveKeys.has(key)));
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(kept));
  } catch {
    // Storage can be off in private windows; the order still holds for this visit.
  }
  return kept;
}

export const heliosTicketGet = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:ticket-get",
  tag: WS_METHODS.heliosTicketGet,
});

export const heliosTicketPriorities = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:ticket-priorities",
  tag: WS_METHODS.heliosTicketPriorities,
});
