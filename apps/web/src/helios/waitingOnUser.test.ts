import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { needsUser, workspaceThreads } from "./state";

const environmentId = EnvironmentId.make("local");

const thread = (id: string, fields: Record<string, unknown> = {}) =>
  ({
    id,
    environmentId,
    archivedAt: null,
    deletedAt: null,
    source: { tags: [] },
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    latestRun: { status: "completed" },
    lastVisitedAt: null,
    pinnedAt: null,
    updatedAt: "2026-12-03T20:52:29.055Z",
    settledAt: null,
    settledOverride: null,
    ...fields,
  }) as unknown as EnvironmentThreadShell;

const failed = { latestRun: { status: "failed" } };
const settled = { settledAt: "2026-12-03T21:00:00.000Z" };
const ids = (threads: ReadonlyArray<EnvironmentThreadShell>) => threads.map((t) => t.id);

describe("workspace threads", () => {
  it("lets a failure go once the thread is settled, as Threads hides it", () => {
    const waiting = workspaceThreads(
      [thread("unseen", failed), thread("let-go", { ...failed, ...settled })],
      environmentId,
    );
    expect(ids(waiting.filter(needsUser))).toEqual(["unseen"]);
  });

  it("keeps a settled thread that still asks for an approval or an answer", () => {
    const waiting = workspaceThreads(
      [
        thread("approval", { ...settled, hasPendingApprovals: true }),
        thread("question", { ...settled, hasPendingUserInput: true }),
      ],
      environmentId,
    );
    expect(ids(waiting.filter(needsUser))).toEqual(["approval", "question"]);
  });

  it("leaves out the orchestrator, scheduled jobs and archived threads", () => {
    const waiting = workspaceThreads(
      [
        thread("home", { ...failed, source: { tags: ["helios:orchestrator"] } }),
        thread("scan", { ...failed, source: { tags: ["helios:system"] } }),
        thread("scheduled", failed),
        thread("elsewhere", { ...failed, environmentId: EnvironmentId.make("remote") }),
        thread("gone", { ...failed, archivedAt: "2026-12-03T21:00:00.000Z" }),
      ],
      environmentId,
      { scheduledThreadIds: ["scheduled", "elsewhere"] },
    );
    expect(ids(waiting)).toEqual(["elsewhere"]);
  });

  it("keeps historical Claude imports out of Threads until opened or continued", () => {
    const waiting = workspaceThreads(
      [
        thread("unopened", { latestRun: null }),
        thread("opened", { latestRun: null, lastVisitedAt: "2026-12-03T20:55:00.000Z" }),
        thread("continued"),
      ],
      environmentId,
      { importedThreadIds: ["unopened", "opened", "continued"] },
    );
    expect(ids(waiting)).toEqual(["opened", "continued"]);
  });
});
