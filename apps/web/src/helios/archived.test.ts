import type { ContextMenuItem } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import type { CommandPaletteActionItem } from "~/components/CommandPalette.logic";
import type { ThreadActionMenuId } from "~/components/threadActionMenu.logic";
import { isArchived, oneArchiveItem } from "./archived";
import { type ArchivedPaletteItems, withArchivedSection } from "./paletteArchive";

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
  }) as unknown as Parameters<typeof isArchived>[0];

it("counts settled, auto-settled and archived threads as one Archived state", () => {
  expect(isArchived(thread({}))).toBe(false);
  expect(isArchived(thread({ settledOverride: "settled" }))).toBe(true);
  expect(isArchived(thread({ settledAt: "2026-12-01T00:00:00Z" }))).toBe(true);
  expect(isArchived(thread({ archivedAt: "2026-12-01T00:00:00Z" }))).toBe(true);
  expect(isArchived(thread({ settledAt: "2026-12-01T00:00:00Z", settledOverride: "active" }))).toBe(
    false,
  );
  expect(isArchived(thread({ settledOverride: "settled", tags: ["helios:orchestrator"] }))).toBe(
    false,
  );
});

it("leaves one Archive item in the thread menu, where Archive was", () => {
  const menu = (settle: "settle" | "unsettle"): Array<ContextMenuItem<ThreadActionMenuId>> => [
    { id: settle, label: "Settle", icon: "circle-check" },
    { id: "auto-settle", label: "Auto-settle behavior" },
    { id: "project-settings", label: "Project settings" },
    { id: "archive", label: "Archive thread", icon: "archive", disabled: true },
    { id: "delete", label: "Delete" },
  ];
  expect(oneArchiveItem(menu("settle"))).toEqual([
    { id: "auto-settle", label: "Auto-archive" },
    { id: "project-settings", label: "Project settings" },
    { id: "settle", label: "Archive thread", icon: "archive" },
    { id: "delete", label: "Delete" },
  ]);
  expect(oneArchiveItem(menu("unsettle"))[2]).toMatchObject({
    id: "unsettle",
    label: "Unarchive thread",
  });
});

it("lists matching archived threads last, folded behind a toggle", () => {
  const row = (title: string): CommandPaletteActionItem => ({
    kind: "action",
    value: `thread:env:${title}`,
    searchTerms: [title],
    title,
    icon: null,
    run: async () => {},
  });
  const live = { value: "threads-search", label: "Threads", items: [row("Deploy live")] };
  const archived = (open: boolean): ArchivedPaletteItems => ({
    threadItems: [row("Deploy old"), row("Unrelated")],
    messageItems: [],
    open,
    toggle: () => {},
    label: "Archived",
    toggleTitle: (count) => (open ? "Hide archived threads" : `Show ${count} archived`),
  });
  const search = (query: string) => ({ query, isInSubmenu: false, now: 0 });

  expect(withArchivedSection([live], archived(false), search(""))).toEqual([live]);

  const folded = withArchivedSection([live], archived(false), search("deploy"));
  expect(folded.map((group) => group.value)).toEqual(["threads-search", "helios-archived"]);
  expect(folded[1]!.items.map((item) => item.title)).toEqual(["Show 1 archived"]);

  const opened = withArchivedSection([live], archived(true), search("deploy"));
  expect(opened[1]!.items.map((item) => item.title)).toEqual([
    "Hide archived threads",
    "Deploy old",
  ]);
});
