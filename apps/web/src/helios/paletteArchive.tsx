import { ArchiveIcon, ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState } from "react";

import {
  type CommandPaletteActionItem,
  type CommandPaletteGroup,
  filterCommandPaletteGroups,
  ITEM_ICON_CLASS,
} from "~/components/CommandPalette.logic";
import { useVisibleThreadShells } from "~/state/entities";
import { isArchived } from "./archived";

const TOGGLE_VALUE = "helios:archived-toggle";

export interface ArchivedPaletteItems {
  readonly threadItems: ReadonlyArray<CommandPaletteActionItem>;
  readonly messageItems: ReadonlyArray<CommandPaletteActionItem>;
  readonly open: boolean;
  readonly toggle: () => void;
  readonly label: string;
  readonly toggleTitle: (count: number) => string;
}

/**
 * Takes archived threads out of the palette's thread and message rows, so Recent and search list
 * only live threads; `withArchivedSection` brings the archived ones back behind a toggle.
 */
export function useArchivedPaletteItems(
  threadItems: ReadonlyArray<CommandPaletteActionItem>,
  messageItems: ReadonlyArray<CommandPaletteActionItem>,
) {
  const gt = useGT();
  const threads = useVisibleThreadShells();
  const [open, setOpen] = useState(false);
  const archivedValues = new Set(
    threads.filter(isArchived).map((thread) => `thread:${thread.environmentId}:${thread.id}`),
  );
  const isArchivedItem = (item: CommandPaletteActionItem) => archivedValues.has(item.value);
  const mark = (item: CommandPaletteActionItem): CommandPaletteActionItem => ({
    ...item,
    icon: <ArchiveIcon className={ITEM_ICON_CLASS} />,
    title: <span className="text-muted-foreground">{item.title}</span>,
    ...(typeof item.title === "string" ? { searchTitle: item.title } : {}),
  });
  return {
    threadItems: threadItems.filter((item) => !isArchivedItem(item)),
    messageItems: messageItems.filter((item) => !isArchivedItem(item)),
    archived: {
      threadItems: threadItems.filter(isArchivedItem).map(mark),
      messageItems: messageItems.filter(isArchivedItem).map(mark),
      open,
      toggle: () => setOpen((value) => !value),
      label: gt("Archived"),
      toggleTitle: (count: number) =>
        open
          ? gt("Hide archived threads")
          : gt("Show {count, plural, one {# archived thread} other {# archived threads}}", {
              count,
            }),
    } satisfies ArchivedPaletteItems,
  };
}

/** Archived threads that match the query, last and folded behind a toggle row. */
export function withArchivedSection(
  groups: ReadonlyArray<CommandPaletteGroup>,
  archived: ArchivedPaletteItems,
  search: { readonly query: string; readonly isInSubmenu: boolean; readonly now: number },
): ReadonlyArray<CommandPaletteGroup> {
  if (archived.threadItems.length === 0 && archived.messageItems.length === 0) return groups;
  const matches = filterCommandPaletteGroups({
    activeGroups: [],
    query: search.query,
    isInSubmenu: search.isInSubmenu,
    projectSearchItems: [],
    threadSearchItems: archived.threadItems,
    threadMessageItems: archived.messageItems,
    now: search.now,
  }).flatMap((group) => group.items);
  if (matches.length === 0) return groups;
  const toggle: CommandPaletteActionItem = {
    kind: "action",
    value: TOGGLE_VALUE,
    searchTerms: [],
    title: archived.toggleTitle(matches.length),
    icon: archived.open ? (
      <ChevronDownIcon className={ITEM_ICON_CLASS} />
    ) : (
      <ChevronRightIcon className={ITEM_ICON_CLASS} />
    ),
    keepOpen: true,
    run: async () => archived.toggle(),
  };
  return [
    ...groups,
    {
      value: "helios-archived",
      label: archived.label,
      items: [toggle, ...(archived.open ? matches : [])],
    },
  ];
}
