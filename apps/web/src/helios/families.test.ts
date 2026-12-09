import { expect, it } from "vite-plus/test";

import { families } from "./families";

const thread = (id: string, at: string) => ({ id, updatedAt: at });

it("nests listed threads under listed parents and keeps loops and orphans at the top", () => {
  const listed = [
    thread("home-child", "2026-12-01"),
    thread("a", "2026-12-02"),
    thread("b", "2026-12-03"),
    thread("c", "2026-12-04"),
    thread("x", "2026-12-05"),
    thread("y", "2026-12-06"),
  ];
  const parents: Record<string, string> = { "home-child": "home", b: "a", c: "a", x: "y", y: "x" };
  const result = families(listed, (item) => parents[item.id] ?? null);
  expect(result.childrenOf.get("a")?.map((item) => item.id)).toEqual(["c", "b"]);
  expect([...result.nested].toSorted()).toEqual(["b", "c"]);
});
