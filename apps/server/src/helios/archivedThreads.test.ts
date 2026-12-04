import { ProjectId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import type * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import { findArchivedThreads, unarchiveIfArchived } from "./archivedThreads.ts";

const archivedAt = DateTime.makeUnsafe("2026-11-01T00:00:00Z");
const shell = (
  id: string,
  title: string,
  archived: boolean,
  updatedAt = "2026-11-02T00:00:00Z",
) => ({
  ...liveThreadShell(ThreadId.make(id)),
  title,
  archivedAt: archived ? archivedAt : null,
  updatedAt: DateTime.makeUnsafe(updatedAt),
});

const threadsWith = (shells: ReadonlyArray<ReturnType<typeof shell>>, dispatched: Array<unknown>) =>
  ({
    getShellSnapshot: () =>
      Effect.succeed({
        threads: shells.filter((thread) => thread.archivedAt === null),
        archivedThreads: shells.filter((thread) => thread.archivedAt !== null),
      }),
    getThreadShell: (id: ThreadId) =>
      Effect.succeed(shells.find((thread) => thread.id === id) ?? null),
    dispatch: (command: unknown) => {
      dispatched.push(command);
      return Effect.succeed({ sequence: dispatched.length, storedEvents: [] });
    },
  }) as unknown as ThreadManagement.ThreadManagementService["Service"];

it.effect("finds archived threads whose title has every word, newest first", () =>
  Effect.gen(function* () {
    const threads = threadsWith(
      [
        shell("old-review", "PR review and profile discussion", true, "2026-10-01T00:00:00Z"),
        shell("new-review", "Profile review follow-up", true),
        shell("live-review", "Review the release", false),
        shell("other", "Old spike", true),
      ],
      [],
    );
    const found = yield* findArchivedThreads(threads, {
      projectId: ProjectId.make("project:a"),
      text: "Review profile",
    });
    expect(found.map((thread) => thread.id)).toEqual(["new-review", "old-review"]);
  }),
);

it.effect("unarchives an archived thread and leaves a live one alone", () =>
  Effect.gen(function* () {
    const dispatched: Array<unknown> = [];
    const threads = threadsWith(
      [shell("archived", "Archived", true), shell("live", "Live", false)],
      dispatched,
    );
    expect(yield* unarchiveIfArchived(threads, ThreadId.make("live"))).toBe(false);
    expect(yield* unarchiveIfArchived(threads, ThreadId.make("missing"))).toBe(false);
    expect(dispatched).toEqual([]);
    expect(yield* unarchiveIfArchived(threads, ThreadId.make("archived"))).toBe(true);
    expect(dispatched).toMatchObject([{ type: "thread.unarchive", threadId: "archived" }]);
  }),
);
