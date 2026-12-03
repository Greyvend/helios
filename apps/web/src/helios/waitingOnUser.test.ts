import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { HeliosInboxItem } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { waitingOnUser } from "./state";

const thread = (id: string, fields: Record<string, unknown> = {}) =>
  ({
    id,
    archivedAt: null,
    deletedAt: null,
    source: { tags: [] },
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    latestRun: { status: "completed" },
    lastVisitedAt: null,
    updatedAt: "2026-12-03T20:52:29.055Z",
    settledAt: null,
    settledOverride: null,
    ...fields,
  }) as unknown as EnvironmentThreadShell;

const request = (threadId: string) =>
  ({ id: `claude:${threadId}`, source: "claude", state: "open", threadId }) as HeliosInboxItem;

const failed = { latestRun: { status: "failed" } };
const settled = { settledAt: "2026-12-03T21:00:00.000Z" };
const ids = (threads: ReadonlyArray<EnvironmentThreadShell>) => threads.map((t) => t.id);

describe("waitingOnUser", () => {
  it("lets a failure go once the thread is settled, as Threads hides it", () => {
    const waiting = waitingOnUser(
      [thread("unseen", failed), thread("let-go", { ...failed, ...settled })],
      [],
    );
    expect(ids(waiting.threads)).toEqual(["unseen"]);
  });

  it("keeps a settled thread that still asks for an approval or an answer", () => {
    const waiting = waitingOnUser(
      [
        thread("approval", { ...settled, hasPendingApprovals: true }),
        thread("question", { ...settled, hasPendingUserInput: true }),
      ],
      [],
    );
    expect(ids(waiting.threads)).toEqual(["approval", "question"]);
  });

  it("counts a thread with an open session request once", () => {
    const waiting = waitingOnUser(
      [thread("asked", { hasPendingUserInput: true }), thread("other", failed)],
      [request("asked")],
    );
    expect(waiting.requests).toHaveLength(1);
    expect(ids(waiting.threads)).toEqual(["other"]);
  });

  it("leaves out the orchestrator, scheduled jobs and archived threads", () => {
    const waiting = waitingOnUser(
      [
        thread("home", { ...failed, source: { tags: ["helios:orchestrator"] } }),
        thread("scan", { ...failed, source: { tags: ["helios:system"] } }),
        thread("gone", { ...failed, archivedAt: "2026-12-03T21:00:00.000Z" }),
      ],
      [],
    );
    expect(waiting.threads).toEqual([]);
  });
});
