import { expect, it } from "vite-plus/test";

import type { CommandPaletteActionItem } from "~/components/CommandPalette.logic";
import { type SettledPaletteItems, withSettledSection } from "./paletteSettled";
import { isArchived, isSettled } from "./settled";

const thread = (fields: {
  archivedAt?: string | null;
  settledAt?: string | null;
  settledOverride?: "settled" | "active" | null;
  tags?: Array<string>;
}) =>
  ({
    archivedAt: fields.archivedAt ?? null,
    settledAt: fields.settledAt ?? null,
    settledOverride: fields.settledOverride ?? null,
    source: { tags: fields.tags ?? [] },
  }) as unknown as Parameters<typeof isSettled>[0];

it("keeps Settled and Archived apart", () => {
  const at = "2026-12-01T00:00:00Z";
  expect(isSettled(thread({}))).toBe(false);
  expect(isSettled(thread({ settledOverride: "settled" }))).toBe(true);
  expect(isSettled(thread({ settledAt: at }))).toBe(true);
  expect(isSettled(thread({ settledAt: at, settledOverride: "active" }))).toBe(false);
  expect(isSettled(thread({ settledOverride: "settled", tags: ["helios:orchestrator"] }))).toBe(
    false,
  );
  expect(isSettled(thread({ settledAt: at, archivedAt: at }))).toBe(false);
  expect(isArchived(thread({ archivedAt: at }))).toBe(true);
  expect(isArchived(thread({ settledAt: at }))).toBe(false);
});

it("lists matching settled threads last, folded behind a toggle", () => {
  const row = (title: string): CommandPaletteActionItem => ({
    kind: "action",
    value: `thread:env:${title}`,
    searchTerms: [title],
    title,
    icon: null,
    run: async () => {},
  });
  const live = { value: "threads-search", label: "Threads", items: [row("Deploy live")] };
  const settled = (open: boolean): SettledPaletteItems => ({
    threadItems: [row("Deploy old"), row("Unrelated")],
    messageItems: [],
    open,
    toggle: () => {},
    label: "Settled",
    toggleTitle: (count) => (open ? "Hide settled threads" : `Show ${count} settled`),
  });
  const search = (query: string) => ({ query, isInSubmenu: false, now: 0 });

  expect(withSettledSection([live], settled(false), search(""))).toEqual([live]);

  const folded = withSettledSection([live], settled(false), search("deploy"));
  expect(folded.map((group) => group.value)).toEqual(["threads-search", "helios-settled"]);
  expect(folded[1]!.items.map((item) => item.title)).toEqual(["Show 1 settled"]);

  const opened = withSettledSection([live], settled(true), search("deploy"));
  expect(opened[1]!.items.map((item) => item.title)).toEqual([
    "Hide settled threads",
    "Deploy old",
  ]);
});
