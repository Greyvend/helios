import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { CommandId, ORCHESTRATION_V2_WS_METHODS, WS_METHODS } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";
import { randomUUID } from "../lib/utils";

export const newCommandId = () => CommandId.make(randomUUID());

export const heliosInboxLive = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "environment-data:helios:inbox",
  tag: WS_METHODS.heliosInboxSubscribe,
});

export const heliosInboxUpdate = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:helios:inbox-update",
  tag: WS_METHODS.heliosInboxUpdate,
});

/** The one thread Helios treats as the orchestrator. The orchestrator tags itself on first run. */
export const ORCHESTRATOR_TAG = "helios:orchestrator";
/** Scanner, autopilot and other scheduled plumbing: shown under Schedules, not in Chats. */
const SYSTEM_TAG = "helios:system";
/** `group:<name>` puts a thread in a custom group on the Chats board. */
const GROUP_TAG_PREFIX = "group:";

const threadTags = (thread: EnvironmentThreadShell): ReadonlyArray<string> =>
  thread.source.tags ?? [];

export const isOrchestrator = (thread: EnvironmentThreadShell) =>
  threadTags(thread).includes(ORCHESTRATOR_TAG);

export const isSystemThread = (thread: EnvironmentThreadShell) =>
  threadTags(thread).includes(SYSTEM_TAG);

/**
 * The sidebar lists work threads only: the orchestrator is Home, and scheduled jobs' threads live
 * under Schedules. Both stay reachable by link.
 */
export const withoutHeliosThreads = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
  threads.filter((thread) => !isSystemThread(thread) && !isOrchestrator(thread));

export const threadGroup = (thread: EnvironmentThreadShell): string | null => {
  const tag = threadTags(thread).find((value) => value.startsWith(GROUP_TAG_PREFIX));
  return tag === undefined ? null : tag.slice(GROUP_TAG_PREFIX.length).trim() || null;
};

export const isLiveThread = (thread: EnvironmentThreadShell) =>
  thread.archivedAt === null && thread.deletedAt === null;

/** Waits on the user: an approval, a question, or a failure they have not looked at. */
export const needsUser = (thread: EnvironmentThreadShell) =>
  thread.hasPendingApprovals ||
  thread.hasPendingUserInput ||
  (thread.latestRun?.status === "failed" &&
    (thread.lastVisitedAt == null || thread.lastVisitedAt < thread.updatedAt));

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

export const clockTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
