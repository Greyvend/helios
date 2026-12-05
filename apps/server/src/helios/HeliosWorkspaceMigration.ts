import {
  CommandId,
  HELIOS_HOME_JOBS,
  HELIOS_INBOX_SCAN_TITLE,
  HELIOS_PREVIOUS_SCAN_PROMPT,
  HELIOS_SCAN_PROMPT,
  HELIOS_ORCHESTRATOR_TAG,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";

import { ServerConfig } from "../config.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import { ManagedProjectFolders } from "../project/ManagedProjectFolders.ts";
import { ScheduledTaskService } from "../scheduledTasks/ScheduledTaskService.ts";

const ProjectMoves = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      threadId: ThreadId,
      fromProjectId: ProjectId,
      projectId: Schema.NullOr(ProjectId),
    }),
  ),
);

const migrate = Effect.gen(function* () {
  const threads = yield* ThreadManagementService;
  const folders = yield* ManagedProjectFolders;
  const schedules = yield* ScheduledTaskService;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { baseDir } = yield* ServerConfig;

  const relocate = Effect.fn("HeliosWorkspaceMigration.relocate")(function* (input: {
    readonly threadId: ThreadId;
    readonly fromProjectId: ProjectId;
    readonly projectId: ProjectId;
    readonly worktreePath: string | null;
  }) {
    if (input.fromProjectId !== input.projectId) {
      yield* threads.dispatch({
        type: "thread.project.adopt-folder",
        commandId: CommandId.make(
          `helios:relocate:${input.threadId}:${input.fromProjectId}:${input.projectId}`,
        ),
        threadId: input.threadId,
        projectId: input.projectId,
        relocation: { fromProjectId: input.fromProjectId, worktreePath: input.worktreePath },
      });
    }
    yield* schedules.moveThreadTasks({ threadIds: [input.threadId], projectId: input.projectId });
  });

  const moveToScratch = Effect.fn("HeliosWorkspaceMigration.moveToScratch")(function* (
    threadId: ThreadId,
    title: string,
    fromProjectId: ProjectId,
    projectId: ProjectId,
  ) {
    const folder =
      fromProjectId === projectId
        ? Option.none()
        : yield* folders.folderForThread({ threadId, projectId, text: title });
    yield* relocate({ threadId, fromProjectId, projectId, worktreePath: Option.getOrNull(folder) });
  });

  const { threads: candidates } = yield* threads.getShellSnapshot();
  for (const shell of candidates) {
    if (!shell.tags?.includes(HELIOS_ORCHESTRATOR_TAG)) continue;
    const { projectId } = yield* folders.ensureScratchProject;
    yield* relocate({
      threadId: shell.id,
      fromProjectId: shell.projectId,
      projectId,
      worktreePath: null,
    });
  }

  const { tasks } = yield* schedules.list();
  for (const task of tasks) {
    if (task.title === HELIOS_INBOX_SCAN_TITLE && task.prompt === HELIOS_PREVIOUS_SCAN_PROMPT) {
      yield* schedules.upsert({ ...task, requireExisting: true, prompt: HELIOS_SCAN_PROMPT });
      continue;
    }
    const job = HELIOS_HOME_JOBS.find(
      (entry) => entry.title === task.title && entry.legacyPrompt === task.prompt,
    );
    if (job === undefined || task.schedule.type !== "interval") continue;
    const { projectId } = yield* folders.ensureScratchProject;
    if (task.threadId !== null) {
      const shell = yield* threads.getThreadShell(task.threadId);
      if (shell !== null) {
        yield* moveToScratch(shell.id, shell.title, shell.projectId, projectId);
        yield* threads.dispatch({
          type: "thread.tag.set",
          commandId: CommandId.make(`helios:system:${shell.id}`),
          threadId: shell.id,
          tag: "helios:system",
          tagged: true,
        });
      }
    }
    yield* schedules.upsert({
      ...task,
      requireExisting: true,
      schedule: task.schedule,
      projectId,
      prompt: job.prompt,
      workspaceStrategy: { type: "root" },
    });
  }

  // An operator-supplied list applies only to the named imported conversations in this state directory.
  const movesPath = path.join(baseDir, "helios-project-moves.json");
  if (!(yield* fs.exists(movesPath))) return;
  const moves = yield* fs
    .readFileString(movesPath)
    .pipe(Effect.flatMap(Schema.decodeUnknownEffect(ProjectMoves)));
  for (const move of moves) {
    if (!move.threadId.startsWith("import:") && !move.threadId.startsWith("thread:import:"))
      continue;
    const shell = yield* threads.getThreadShell(move.threadId);
    const projectId = move.projectId ?? (yield* folders.ensureScratchProject).projectId;
    if (shell === null || (shell.projectId !== move.fromProjectId && shell.projectId !== projectId))
      continue;
    if (move.projectId === null) {
      yield* moveToScratch(shell.id, shell.title, shell.projectId, projectId);
    } else {
      yield* relocate({ ...move, projectId, worktreePath: null });
    }
  }
});

export const layer = Layer.effectDiscard(
  migrate.pipe(
    Effect.retry({ schedule: Schedule.spaced("10 seconds"), times: 5 }),
    Effect.catchCause((cause) => Effect.logWarning("Helios workspace migration failed", { cause })),
    Effect.forkScoped,
    Effect.asVoid,
  ),
);
