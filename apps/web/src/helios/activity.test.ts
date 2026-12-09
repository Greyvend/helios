import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { beforeEach, expect, it } from "vite-plus/test";

import {
  activityStore,
  clearActivity,
  markThreadActivityRead,
  recordThreadActivity,
} from "./activity";

const thread = (tags: ReadonlyArray<string> = []) =>
  ({
    id: "thread-1",
    title: "CJIS AI lead",
    source: { tags },
    latestRun: { runId: "run-1" },
  }) as unknown as EnvironmentThreadShell;

const record = (
  shell: EnvironmentThreadShell,
  kind: "completion" | "input",
  status: string,
  viewing = false,
) =>
  recordThreadActivity({
    environmentId: "env",
    thread: shell,
    kind,
    status,
    title: "Thread completed",
    viewing,
  });

beforeEach(() => clearActivity());

it("records every thread's notification once, read when its thread is open", () => {
  expect(record(thread(), "completion", "ready")).toBe(true);
  expect(record(thread(), "completion", "ready")).toBe(true);
  expect(record(thread(), "input", "approval", true)).toBe(true);
  expect(activityStore.snapshot().map(({ kind, read }) => ({ kind, read }))).toEqual([
    { kind: "approval", read: true },
    { kind: "completed", read: false },
  ]);
});

it("scheduled jobs' threads notify only when they fail", () => {
  const job = thread(["helios:system"]);
  expect(record(job, "completion", "ready")).toBe(false);
  expect(record(job, "input", "input")).toBe(false);
  expect(record(job, "input", "failed")).toBe(true);
  expect(activityStore.snapshot().map(({ kind }) => kind)).toEqual(["failed"]);
});

it("a main chat that finishes lights its icon instead of a toast, until it is opened", () => {
  const home = thread(["helios:orchestrator"]);
  expect(record(home, "completion", "ready")).toBe(false);
  expect(record(thread(["helios:project-home"]), "input", "input")).toBe(true);
  expect(activityStore.snapshot().map(({ read }) => read)).toEqual([false, false]);
  markThreadActivityRead("thread-1");
  expect(activityStore.snapshot().map(({ read }) => read)).toEqual([true, true]);
});
