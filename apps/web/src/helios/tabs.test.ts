import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { neighborOf, type Tab, tabKey, withMoved, withPinToggled, withTab } from "./tabs";

const tab = (id: string, pinned = false): Tab => ({
  environmentId: EnvironmentId.make("env"),
  threadId: ThreadId.make(id),
  pinned,
});
const ids = (list: ReadonlyArray<Tab>) =>
  list.map((item) => `${item.threadId}${item.pinned ? "*" : ""}`);

it("keeps pinned tabs first, and every tab inside its own group", () => {
  const list = [tab("a", true), tab("b"), tab("c"), tab("d")];
  expect(ids(withPinToggled(list, tabKey(tab("c"))))).toEqual(["a*", "c*", "b", "d"]);
  expect(ids(withPinToggled(list, tabKey(tab("a"))))).toEqual(["a", "b", "c", "d"]);
  expect(ids(withMoved(list, tabKey(tab("d")), 0))).toEqual(["a*", "d", "b", "c"]);
  expect(ids(withMoved(list, tabKey(tab("a")), 3))).toEqual(["a*", "b", "c", "d"]);
  expect(
    withTab(list, { environmentId: tab("b").environmentId, threadId: tab("b").threadId }),
  ).toBe(list);
});

it("shows the next tab after a close, else the one before", () => {
  const list = [tab("a"), tab("b"), tab("c")];
  expect(neighborOf(list, tabKey(tab("b")))?.threadId).toBe("c");
  expect(neighborOf(list, tabKey(tab("c")))?.threadId).toBe("b");
  expect(neighborOf([tab("a")], tabKey(tab("a")))).toBeNull();
});
