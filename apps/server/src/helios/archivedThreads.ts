import {
  CommandId,
  type OrchestrationV2ThreadShell,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";

type Threads = ThreadManagement.ThreadManagementService["Service"];

/**
 * Archived threads the orchestrator's thread tools list after the live ones, so work still finds
 * the thread that owns it. Matched by title: every word of `text` must appear in it.
 */
export const findArchivedThreads = (
  threads: Threads,
  input: {
    readonly projectId: ProjectId | null;
    readonly text: string | undefined;
    readonly includeSubagents?: boolean;
    readonly limit?: number;
  },
) =>
  threads
    .getShellSnapshot({
      location: "archive",
      ...(input.projectId === null ? {} : { projectId: input.projectId }),
    })
    .pipe(
      Effect.map((snapshot) => {
        const words = (input.text ?? "").toLocaleLowerCase().split(/\s+/).filter(Boolean);
        return snapshot.archivedThreads
          .filter(
            (thread: OrchestrationV2ThreadShell) =>
              thread.archivedAt !== null &&
              thread.lineage.sideChat !== true &&
              (input.includeSubagents === true ||
                thread.lineage.relationshipToParent !== "subagent") &&
              words.every((word) => thread.title.toLocaleLowerCase().includes(word)),
          )
          .toSorted(
            (left, right) =>
              DateTime.toEpochMillis(right.updatedAt) - DateTime.toEpochMillis(left.updatedAt),
          )
          .slice(0, input.limit ?? 20);
      }),
    );

/**
 * T3 Code refuses messages, settle and the other triage commands on an archived thread. Helios
 * unarchives it first, so routing work to an archived thread just brings it back.
 */
export const unarchiveIfArchived = Effect.fn("Helios.unarchiveIfArchived")(function* (
  threads: Threads,
  threadId: ThreadId,
) {
  const shell = yield* threads.getThreadShell(threadId);
  if (shell === null || shell.archivedAt === null) return false;
  const now = yield* Clock.currentTimeMillis;
  yield* threads.dispatch({
    type: "thread.unarchive",
    commandId: CommandId.make(`helios:unarchive:${threadId}:${now}`),
    threadId,
  });
  return true;
});
