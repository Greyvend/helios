import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, expect, it } from "vite-plus/test";

import {
  closePane,
  focusPane,
  isPaneOpen,
  movePane,
  openPane,
  paneKey,
  paneStore,
  queuePaneRun,
  setPaneGrow,
  takePaneRun,
} from "./panes";

const ref = (id: string) => scopeThreadRef(EnvironmentId.make("env"), ThreadId.make(id));
const keys = () => paneStore.snapshot().panes.map(paneKey);

beforeEach(() => {
  for (const key of keys()) closePane(key);
});

it("opens threads side by side once each, focusing the one opened or reopened", () => {
  openPane(ref("a"));
  openPane(ref("b"));
  expect(keys()).toEqual(["env:a", "env:b"]);
  expect(paneStore.snapshot().focused).toBe("env:b");

  openPane(ref("a"));
  expect(keys()).toEqual(["env:a", "env:b"]);
  expect(paneStore.snapshot().focused).toBe("env:a");
  expect(isPaneOpen("env", "b")).toBe(true);
});

it("reorders, resizes and closes panes", () => {
  openPane(ref("a"));
  openPane(ref("b"));
  openPane(ref("c"));
  movePane("env:c", 0);
  expect(keys()).toEqual(["env:c", "env:a", "env:b"]);

  setPaneGrow(new Map([["env:a", 2]]));
  expect(paneStore.snapshot().panes.map(({ grow }) => grow)).toEqual([1, 2, 1]);

  focusPane("env:a");
  closePane("env:a");
  expect(keys()).toEqual(["env:c", "env:b"]);
  expect(paneStore.snapshot().focused).toBeNull();
});

it("hands a pane's Run to the main view once", () => {
  queuePaneRun(ref("a"), "ls");
  expect(takePaneRun(ref("a"))).toBe("ls");
  expect(takePaneRun(ref("a"))).toBeUndefined();
});
