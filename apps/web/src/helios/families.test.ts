import { expect, it } from "vite-plus/test";

import { families, graphRows } from "./families";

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

it("lays a family out as a graph: a parent's line runs on while more of its children follow", () => {
  const [a, b, c, d, e, f] = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id }));
  // a ─┬─ b ── c
  //    └─ d       and e, f alone
  const childrenOf = new Map([
    ["a", [b!, d!]],
    ["b", [c!]],
  ]);
  const rows = graphRows([a!, e!, f!], childrenOf).map(({ thread, ...rest }) => ({
    id: thread.id,
    ...rest,
  }));
  expect(rows).toEqual([
    { id: "a", depth: 0, family: 0, through: [], from: null, down: true },
    { id: "b", depth: 1, family: 0, through: [0], from: 0, down: true },
    { id: "c", depth: 2, family: 0, through: [0], from: 1, down: false },
    { id: "d", depth: 1, family: 0, through: [], from: 0, down: false },
    { id: "e", depth: 0, family: -1, through: [], from: null, down: false },
    { id: "f", depth: 0, family: -1, through: [], from: null, down: false },
  ]);
});
