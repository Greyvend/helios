import { CommandId, HeliosInboxError, type ProjectId, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { ProjectStoreV2 } from "../orchestration-v2/ProjectStore.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import { ScheduledTaskService } from "../scheduledTasks/ScheduledTaskService.ts";

const failure = (message: string) => (cause: unknown) => new HeliosInboxError({ message, cause });

/**
 * Lists a thread under another project. It keeps working in its own folder on its branch, so its
 * files and conversation stay; only the project it belongs to, and its scheduled tasks, change.
 */
export const moveThreadToProject = Effect.fn("Helios.moveThreadToProject")(function* (input: {
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
}) {
  const threads = yield* ThreadManagementService;
  const projects = yield* ProjectStoreV2;
  const schedules = yield* ScheduledTaskService;
  const shell = yield* threads
    .getThreadShell(input.threadId)
    .pipe(Effect.mapError(failure("Could not read the thread.")));
  if (shell === null) return yield* new HeliosInboxError({ message: "The thread does not exist." });
  if (shell.projectId === input.projectId) return { moved: false };
  const target = yield* projects
    .get(input.projectId)
    .pipe(Effect.mapError(failure("Could not read the project.")));
  if (Option.isNone(target)) {
    return yield* new HeliosInboxError({ message: "The project does not exist." });
  }
  const source = yield* projects
    .get(shell.projectId)
    .pipe(Effect.mapError(failure("Could not read the thread's project.")));
  const folder = shell.worktreePath ?? Option.getOrNull(source)?.workspaceRoot ?? null;
  const moveId = `helios:move:${input.threadId}:${shell.projectId}:${input.projectId}`;
  yield* threads
    .dispatch({
      type: "thread.project.adopt-folder",
      commandId: CommandId.make(moveId),
      threadId: input.threadId,
      projectId: input.projectId,
      relocation: { fromProjectId: shell.projectId, worktreePath: folder },
    })
    .pipe(
      Effect.mapError(
        (error) =>
          new HeliosInboxError({
            // A refusal names its reason, such as work still running or a linked pull request.
            message:
              "cause" in error && typeof error.cause === "string" && error.cause.length > 0
                ? error.cause
                : error.message,
            cause: error,
          }),
      ),
    );
  // The move clears the branch; the folder is unchanged, so its branch is too.
  if (shell.branch !== null) {
    yield* threads
      .dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make(`${moveId}:branch`),
        threadId: input.threadId,
        branch: shell.branch,
      })
      .pipe(Effect.mapError(failure("Moved the thread, but could not restore its branch.")));
  }
  yield* schedules
    .moveThreadTasks({ threadIds: [input.threadId], projectId: input.projectId })
    .pipe(Effect.mapError(failure("Moved the thread, but not its scheduled tasks.")));
  return { moved: true };
});
