import { CheckCheckIcon, ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { part, plural, useGT } from "gt-react";
import { useState } from "react";

import {
  type CommandPaletteActionItem,
  type CommandPaletteGroup,
  filterCommandPaletteGroups,
  ITEM_ICON_CLASS,
} from "~/components/CommandPalette.logic";
import { useVisibleThreadShells } from "~/state/entities";
import { isSettled } from "./settled";

const TOGGLE_VALUE = "helios:settled-toggle";

export interface SettledPaletteItems {
  readonly threadItems: ReadonlyArray<CommandPaletteActionItem>;
  readonly messageItems: ReadonlyArray<CommandPaletteActionItem>;
  readonly open: boolean;
  readonly toggle: () => void;
  readonly label: string;
  readonly toggleTitle: (count: number) => string;
}

/**
 * Takes settled threads out of the palette's thread and message rows, so Recent and search list
 * only active work; `withSettledSection` brings the settled ones back, dimmed, behind a toggle.
 */
export function useSettledPaletteItems(
  threadItems: ReadonlyArray<CommandPaletteActionItem>,
  messageItems: ReadonlyArray<CommandPaletteActionItem>,
) {
  const gt = useGT();
  const threads = useVisibleThreadShells();
  const [open, setOpen] = useState(false);
  const settledValues = new Set(
    threads.filter(isSettled).map((thread) => `thread:${thread.environmentId}:${thread.id}`),
  );
  const isSettledItem = (item: CommandPaletteActionItem) => settledValues.has(item.value);
  const mark = (item: CommandPaletteActionItem): CommandPaletteActionItem => ({
    ...item,
    icon: <CheckCheckIcon className={ITEM_ICON_CLASS} />,
    title: <span className="text-muted-foreground">{item.title}</span>,
    ...(typeof item.title === "string" ? { searchTitle: item.title } : {}),
  });
  return {
    threadItems: threadItems.filter((item) => !isSettledItem(item)),
    messageItems: messageItems.filter((item) => !isSettledItem(item)),
    settled: {
      threadItems: threadItems.filter(isSettledItem).map(mark),
      messageItems: messageItems.filter(isSettledItem).map(mark),
      open,
      toggle: () => setOpen((value) => !value),
      label: gt`Settled`,
      toggleTitle: (count: number) =>
        open
          ? gt`Hide settled threads`
          : gt`${plural(
              { count },
              {
                one: part`Show ${{ count }} settled thread`,
                other: part`Show ${{ count }} settled threads`,
              },
            )}`,
    } satisfies SettledPaletteItems,
  };
}

/** Settled threads that match the query, last and folded behind a toggle row. */
export function withSettledSection(
  groups: ReadonlyArray<CommandPaletteGroup>,
  settled: SettledPaletteItems,
  search: { readonly query: string; readonly isInSubmenu: boolean; readonly now: number },
): ReadonlyArray<CommandPaletteGroup> {
  if (settled.threadItems.length === 0 && settled.messageItems.length === 0) return groups;
  const matches = filterCommandPaletteGroups({
    activeGroups: [],
    query: search.query,
    isInSubmenu: search.isInSubmenu,
    projectSearchItems: [],
    threadSearchItems: settled.threadItems,
    threadMessageItems: settled.messageItems,
    now: search.now,
  }).flatMap((group) => group.items);
  if (matches.length === 0) return groups;
  const toggle: CommandPaletteActionItem = {
    kind: "action",
    value: TOGGLE_VALUE,
    searchTerms: [],
    title: settled.toggleTitle(matches.length),
    icon: settled.open ? (
      <ChevronDownIcon className={ITEM_ICON_CLASS} />
    ) : (
      <ChevronRightIcon className={ITEM_ICON_CLASS} />
    ),
    keepOpen: true,
    run: async () => settled.toggle(),
  };
  return [
    ...groups,
    {
      value: "helios-settled",
      label: settled.label,
      items: [toggle, ...(settled.open ? matches : [])],
    },
  ];
}
