import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as HeliosInbox from "../../../helios/HeliosInbox.ts";
import { moveThreadToProject } from "../../../helios/moveThread.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { dispatchFailure, newCommandId, readThread } from "../../threadAccess.ts";
import { HeliosToolkit } from "./tools.ts";

const toFailure = (error: { readonly message: string }) =>
  new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message });

export const layer = McpToolAccess.toLayer(HeliosToolkit, {
  helios_inbox_read: McpToolAccess.reads((input) =>
    HeliosInbox.HeliosInbox.pipe(
      Effect.flatMap((inbox) => inbox.snapshot(input)),
      Effect.mapError(toFailure),
    ),
  ),
  helios_inbox_sync: McpToolAccess.writes((input) =>
    HeliosInbox.HeliosInbox.pipe(
      Effect.flatMap((inbox) => inbox.sync(input)),
      Effect.mapError(toFailure),
    ),
  ),
  helios_inbox_create: McpToolAccess.writes((input) =>
    HeliosInbox.HeliosInbox.pipe(
      Effect.flatMap((inbox) => inbox.create(input)),
      Effect.mapError(toFailure),
    ),
  ),
  helios_todo_ask: McpToolAccess.writesThreads(
    (input) => [input.threadId],
    (input) =>
      Effect.gen(function* () {
        const { projection } = yield* readThread(input.threadId);
        const inbox = yield* HeliosInbox.HeliosInbox;
        return yield* inbox
          .ask({ ...input, threadId: projection.thread.id })
          .pipe(Effect.mapError(toFailure));
      }),
  ),
  helios_todoist_sync: McpToolAccess.writes((input) =>
    HeliosInbox.HeliosInbox.pipe(
      Effect.flatMap((inbox) => inbox.syncTodoist(input)),
      Effect.mapError(toFailure),
    ),
  ),
  helios_inbox_update: McpToolAccess.writes((input) =>
    HeliosInbox.HeliosInbox.pipe(
      Effect.flatMap((inbox) => inbox.update(input)),
      Effect.mapError(toFailure),
    ),
  ),
  helios_job_report: McpToolAccess.writes((input) =>
    HeliosInbox.HeliosInbox.pipe(
      Effect.flatMap((inbox) => inbox.reportJob(input)),
      Effect.as({}),
      Effect.mapError(toFailure),
    ),
  ),
  helios_priorities_set: McpToolAccess.writes((input) =>
    HeliosInbox.HeliosInbox.pipe(
      Effect.flatMap((inbox) => inbox.setPriorities(input)),
      Effect.mapError(toFailure),
    ),
  ),
  helios_thread_tag: McpToolAccess.writesThreads(
    (input) => [input.threadId],
    (input) =>
      Effect.gen(function* () {
        const { threads, projection } = yield* readThread(input.threadId);
        const result = yield* threads
          .dispatch({
            type: "thread.tag.set",
            commandId: yield* newCommandId(),
            threadId: projection.thread.id,
            tag: input.tag,
            tagged: input.tagged,
          })
          .pipe(Effect.mapError(dispatchFailure));
        return { sequence: result.sequence };
      }),
  ),
  helios_thread_move: McpToolAccess.writesThreads(
    (input) => [input.threadId],
    (input) =>
      Effect.gen(function* () {
        const { projection } = yield* readThread(input.threadId);
        return yield* moveThreadToProject({
          threadId: projection.thread.id,
          projectId: input.projectId,
        }).pipe(Effect.mapError(toFailure));
      }),
  ),
});
