import {
  type EnvironmentThreadShell,
  threadRuntimeCanArchive,
} from "@t3tools/client-runtime/state/models";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadChipCopyTarget } from "@t3tools/client-runtime/thread-reference";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { PinIcon, PinOffIcon, PlusIcon, XIcon } from "lucide-react";
import { type MouseEvent, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";

import { openCommandPalette, isCommandPaletteOpen } from "~/commandPaletteBus";
import { useCommandPaletteStore } from "~/commandPaletteStore";
import { threadShortcutContext } from "~/components/Sidebar.logic";
import { resolveShortcutCommand, threadJumpIndexFromCommand } from "~/keybindings";
import { isModelPickerOpen } from "~/modelPickerVisibility";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { Kbd } from "~/components/ui/kbd";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { isElectron } from "~/env";
import { readLocalApi } from "~/localApi";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { useThreadActions } from "~/hooks/useThreadActions";
import { ThreadRenameInput } from "~/components/sidebar/SidebarThreadRow";
import { RENAME_FIELD_CLASS } from "./ListParts";
import { configuredHostedAppUrl } from "~/hostedPairing";
import { m } from "~/i18n/messages";
import { copyThreadReference } from "~/lib/copyThreadReference";
import { cn } from "~/lib/utils";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";
import { openPane } from "./panes";
import { canForkThread, useForkThread } from "./useForkThread";
import { useMoveThread } from "./useMoveThread";
import { useRenameThread } from "./useRenameThread";
import { isSettled } from "./settled";
import { heliosInboxLive, pickOrchestrator, topicTicket } from "./state";
import { ThreadLeadGlyph, usePriorityMenu } from "./PriorityIcon";
import { ThreadAttentionDot, useThreadStatus } from "./StatusIcon";
import {
  closeOtherTabs,
  closeTab,
  closeTabsToRight,
  moveTab,
  neighborOf,
  openTab,
  type Tab,
  tabAtJump,
  tabKey,
  tabStore,
  togglePinTab,
} from "./tabs";

const isMac = () => navigator.platform.startsWith("Mac");
const PINNED_NOTICE_MS = 3000;
// Unread marks a finished turn, so a thread with none has nothing to come back to.
const hasFinishedTurn = canForkThread;
// ⌘W there closes that surface's own tab or terminal, as in T3 Code.
const OWN_CLOSE_AREAS =
  '[data-workspace-area="terminal"], [data-workspace-area="panel"], [data-right-panel-tabbar], [data-right-panel-surface-content], [data-helios-pane]';

/**
 * Threads open as tabs above the main view, like Linear's: opening a thread adds its tab, ⌘W closes
 * it, and ⌃⇧P pins it. A pinned tab asks for a second ⌘W. Home is a nav tab, never a thread tab.
 * ⌘T shows a New tab while Cmd-K picks what it opens.
 */
export function HeliosTabs(props: {
  readonly mainThreadRef: ScopedThreadRef | null;
  readonly hidden: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const threadActions = useThreadActions();
  const renameThread = useRenameThread();
  const forkThread = useForkThread();
  const moveThread = useMoveThread();
  const projects = useProjects();
  const [renaming, setRenaming] = useState<string | null>(null);
  const tabs = useSyncExternalStore(tabStore.subscribe, tabStore.snapshot);
  const threads = useQuietThreadShells();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const [notice, setNotice] = useState<string | null>(null);
  const priorityMenu = usePriorityMenu();
  const environmentId = usePrimaryEnvironmentId();
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [newTabSession, setNewTabSession] = useState<number | null>(null);
  const newTab = useCommandPaletteStore(
    (palette) => palette.open && palette.session === newTabSession,
  );
  const orchestrator = pickOrchestrator(threads);
  const mainKey = props.mainThreadRef === null ? null : tabKey(props.mainThreadRef);
  const homeKey =
    orchestrator === null
      ? null
      : tabKey({ environmentId: orchestrator.environmentId, threadId: orchestrator.id });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the route opens threads from anywhere (links, palette, Threads); each one it shows gets a tab
  useEffect(() => {
    if (props.mainThreadRef !== null && mainKey !== homeKey) openTab(props.mainThreadRef);
  }, [props.mainThreadRef, mainKey, homeKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the pinned-tab notice is a timed hint
  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), PINNED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const byKey = new Map(
    threads.map((thread) => [
      tabKey({ environmentId: thread.environmentId, threadId: thread.id }),
      thread,
    ]),
  );
  const shown = tabs.flatMap((tab) => {
    const thread = byKey.get(tabKey(tab));
    return thread === undefined || tabKey(tab) === homeKey ? [] : [{ tab, thread }];
  });

  const show = (tab: Tab) =>
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(tab) });

  const leave = (key: string) => {
    if (key !== mainKey) return Promise.resolve();
    const next = neighborOf(
      shown.map(({ tab }) => tab),
      key,
    );
    return next === null
      ? navigate({ to: "/threads" })
      : navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(next) });
  };

  const close = (key: string) => {
    setNotice(null);
    void leave(key);
    closeTab(key);
  };

  // Leaves the tab first, so archiving the open thread shows its neighbour, not a new draft.
  const archive = async (tab: Tab) => {
    const key = tabKey(tab);
    await leave(key);
    const result = await threadActions.archiveThread(
      scopeThreadRef(tab.environmentId, tab.threadId),
    );
    if (result._tag === "Success") closeTab(key);
  };

  // Leaves the tab too: a thread on screen is read again at once.
  const markUnread = (tab: Tab) => {
    threadActions.markThreadUnread(scopeThreadRef(tab.environmentId, tab.threadId));
    void leave(tabKey(tab));
  };

  const openNewTab = () => {
    openCommandPalette();
    setNewTabSession(useCommandPaletteStore.getState().session);
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat) return;
    const activeEntry = shown.find(({ tab }) => tabKey(tab) === mainKey);
    const active = activeEntry?.tab;
    const mod = isMac() ? event.metaKey : event.ctrlKey;
    // T3 Code's thread.jump.N (Cmd+1…9 on desktop) picked sidebar rows; Helios has tabs instead.
    if (mod && !isCommandPaletteOpen() && !isModelPickerOpen()) {
      const jump = threadJumpIndexFromCommand(
        resolveShortcutCommand(event, keybindings, {
          platform: navigator.platform,
          matchCommand: (candidate) => threadJumpIndexFromCommand(candidate) !== null,
          readContext: () => threadShortcutContext(props.mainThreadRef),
        }) ?? "",
      );
      const target = jump === null ? undefined : tabAtJump(shown, jump);
      if (target !== undefined) {
        event.preventDefault();
        event.stopImmediatePropagation();
        show(target.tab);
        return;
      }
    }
    if (event.code === "KeyT" && mod && !event.shiftKey && !event.altKey) {
      if (document.activeElement?.closest(OWN_CLOSE_AREAS)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openNewTab();
      return;
    }
    if (event.code === "KeyW" && mod && !event.shiftKey && !event.altKey) {
      if (active === undefined) return;
      if (document.activeElement?.closest(OWN_CLOSE_AREAS)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const key = tabKey(active);
      if (active.pinned && notice !== key) setNotice(key);
      else close(key);
      return;
    }
    const unread = isMac()
      ? event.metaKey && event.shiftKey && !event.ctrlKey && !event.altKey
      : event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey;
    if (event.code === "KeyU" && unread && active !== undefined) {
      if (!hasFinishedTurn(activeEntry?.thread)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      markUnread(active);
      return;
    }
    const pin = isMac()
      ? event.ctrlKey && event.shiftKey && !event.metaKey && !event.altKey
      : event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey;
    if (event.code === "KeyP" && pin && active !== undefined) {
      event.preventDefault();
      event.stopImmediatePropagation();
      togglePinTab(tabKey(active));
      return;
    }
    if (event.key === "Tab" && event.ctrlKey && !event.metaKey && !event.altKey) {
      if (shown.length < 2) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const at = shown.findIndex(({ tab }) => tabKey(tab) === mainKey);
      const step = event.shiftKey ? -1 : 1;
      const next = shown[(at + step + shown.length) % shown.length];
      if (next !== undefined) show(next.tab);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tab shortcuts listen on the window, before T3 Code's own ⌘W
  useEffect(() => {
    if (props.hidden) return;
    const keydown = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }, [props.hidden]);

  const openMenu = async (event: MouseEvent, tab: Tab) => {
    event.preventDefault();
    const api = readLocalApi();
    if (api === undefined) return;
    const key = tabKey(tab);
    const pinShortcut = isMac() ? "⌃⇧P" : "Alt+Shift+P";
    const closeShortcut = isMac() ? "⌘W" : "Ctrl+W";
    const unreadShortcut = isMac() ? "⌘⇧U" : "Alt+Shift+U";
    const at = shown.findIndex((item) => tabKey(item.tab) === key);
    const thread = shown[at]?.thread;
    const destinations = projects.filter(
      (project) => project.environmentId === tab.environmentId && project.id !== thread?.projectId,
    );
    const picked = await api.contextMenu.show(
      [
        {
          id: "pin",
          label: tab.pinned ? gt`Unpin tab` : gt`Pin tab`,
          icon: tab.pinned ? "pin-off" : "pin",
          detail: pinShortcut,
        },
        { id: "beside", label: gt`Split`, icon: "columns-2" },
        { id: "fork", label: gt`Fork`, icon: "git-branch", disabled: !canForkThread(thread) },
        { id: "rename", label: gt`Rename…`, icon: "pencil", separatorBefore: true },
        { id: "copy", label: gt`Copy link`, icon: "copy" },
        {
          id: "unread",
          label: gt`Mark as unread`,
          icon: "mail-open",
          detail: unreadShortcut,
          disabled: !hasFinishedTurn(thread),
        },
        {
          id: "priority",
          label: gt`Priority`,
          icon: "signal-high",
          disabled: thread === undefined,
          children:
            thread === undefined
              ? []
              : priorityMenu.items(
                  thread,
                  topicTicket(thread, inbox.data?.threadTickets?.[thread.id]) !== null,
                ),
        },
        {
          id: "move",
          label: gt`Move to project`,
          icon: "folder-tree",
          disabled: destinations.length === 0,
          children: destinations.map((project) => ({
            id: `move:${project.id}`,
            label:
              project.projectIcon?.kind === "emoji"
                ? `${project.projectIcon.emoji} ${project.title}`
                : project.title,
          })),
        },
        {
          id: "close",
          label: gt`Close tab`,
          icon: "x",
          detail: closeShortcut,
          separatorBefore: true,
        },
        { id: "others", label: gt`Close other tabs`, icon: "x", disabled: shown.length < 2 },
        {
          id: "right",
          label: gt`Close tabs to the right`,
          icon: "arrow-right-to-line",
          disabled: shown.slice(at + 1).every((item) => item.tab.pinned),
        },
        thread !== undefined && isSettled(thread)
          ? {
              id: "unsettle",
              label: gt`Un-settle thread`,
              icon: "circle-check",
              separatorBefore: true,
            }
          : {
              id: "settle",
              label: gt`Settle thread`,
              icon: "circle-check",
              disabled: thread === undefined,
              separatorBefore: true,
            },
        {
          id: "archive",
          label: gt`Archive thread`,
          icon: "archive",
          destructive: true,
          disabled: !threadRuntimeCanArchive(thread?.runtime),
        },
      ],
      { x: event.clientX, y: event.clientY },
      contextMenuSourceOf(event),
    );
    if (picked === "pin") togglePinTab(key);
    else if (picked === "beside") openPane(tab);
    else if (picked === "archive") void archive(tab);
    else if (picked === "settle") {
      void threadActions.settleThread(scopeThreadRef(tab.environmentId, tab.threadId));
    } else if (picked === "unsettle") {
      void threadActions.unsettleThread(scopeThreadRef(tab.environmentId, tab.threadId));
    } else if (picked === "rename") setRenaming(key);
    else if (picked === "unread") markUnread(tab);
    else if (thread !== undefined && priorityMenu.apply(thread, picked)) return;
    else if (picked?.startsWith("move:") && thread !== undefined) {
      const project = destinations.find((candidate) => `move:${candidate.id}` === picked);
      if (project !== undefined) void moveThread(thread, project);
    } else if (picked === "fork" && thread !== undefined) void forkThread(thread);
    else if (picked === "copy" && thread !== undefined) {
      void copyThreadReference(
        threadChipCopyTarget(tab, thread.title, configuredHostedAppUrl(), m),
      );
    } else if (picked === "close") close(key);
    else if (picked === "others") {
      if (mainKey !== null && mainKey !== key && !tab.pinned) show(tab);
      closeOtherTabs(key);
    } else if (picked === "right") {
      const main = shown.findIndex((item) => tabKey(item.tab) === mainKey);
      if (main > at && !shown[main]!.tab.pinned) show(tab);
      closeTabsToRight(key);
    }
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over === null || active.id === over.id) return;
    moveTab(
      String(active.id),
      tabs.findIndex((tab) => tabKey(tab) === over.id),
    );
  };

  const noticeTab = shown.find(({ tab }) => tabKey(tab) === notice);

  return (
    <>
      {(shown.length === 0 && !newTab) || props.hidden ? null : (
        <div
          role="tablist"
          aria-label={gt`Open threads`}
          data-helios-tabs
          className={cn(
            "flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b bg-muted/40 px-2 pb-0.5 [scrollbar-width:none] max-sm:hidden",
            isElectron && "drag-region",
          )}
        >
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={TAB_DRAG_MODIFIERS}
            onDragEnd={onDragEnd}
          >
            <SortableContext
              items={shown.map(({ tab }) => tabKey(tab))}
              strategy={horizontalListSortingStrategy}
            >
              {shown.map(({ tab, thread }) => (
                <TabButton
                  key={tabKey(tab)}
                  tab={tab}
                  thread={thread}
                  active={!newTab && tabKey(tab) === mainKey}
                  onSelect={() => show(tab)}
                  onClose={() => close(tabKey(tab))}
                  onUnpin={() => togglePinTab(tabKey(tab))}
                  onMenu={(event) => void openMenu(event, tab)}
                  renaming={renaming === tabKey(tab)}
                  ticketId={topicTicket(thread, inbox.data?.threadTickets?.[thread.id])?.id ?? null}
                  onRename={(title) => {
                    setRenaming(null);
                    if (title !== null) renameThread(thread, title);
                  }}
                />
              ))}
            </SortableContext>
          </DndContext>
          {newTab ? (
            <div
              role="tab"
              aria-selected
              className="flex h-7 w-52 min-w-28 shrink select-none items-center gap-2 rounded-lg border border-foreground/16 bg-foreground/[0.07] pr-1.5 pl-2.5 text-foreground text-xs shadow-xs"
            >
              <PlusIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{gt`New tab`}</span>
            </div>
          ) : (
            <SharedTooltipTrigger
              label={`${gt`New tab`} (${isMac() ? "⌘T" : "Ctrl+T"})`}
              side="bottom"
              render={
                <button
                  type="button"
                  aria-label={gt`New tab`}
                  onClick={openNewTab}
                  className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground [-webkit-app-region:no-drag] hover:bg-foreground/5 hover:text-foreground"
                />
              }
            >
              <PlusIcon className="size-3.5" />
            </SharedTooltipTrigger>
          )}
        </div>
      )}
      {noticeTab === undefined ? null : (
        <div
          role="status"
          className="fixed right-4 bottom-4 z-100 flex items-center gap-2.5 rounded-xl border bg-popover py-2 pr-2 pl-3 text-popover-foreground text-sm shadow-xl shadow-black/25 transition-[opacity,translate] duration-200 ease-out starting:translate-y-2 starting:opacity-0"
        >
          <PinIcon aria-hidden className="size-4 text-muted-foreground" />
          <span className="flex items-center gap-1">
            <T>
              Press{" "}
              <Kbd>
                <Var>{isMac() ? "⌘" : "Ctrl"}</Var>
              </Kbd>{" "}
              <Kbd>W</Kbd> again to close this pinned tab
            </T>
          </span>
          <button
            type="button"
            aria-label={gt`Dismiss`}
            onClick={() => setNotice(null)}
            className="ml-2 flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>
      )}
    </>
  );
}

const TAB_DRAG_MODIFIERS = [restrictToHorizontalAxis, restrictToFirstScrollableAncestor];

function TabButton(props: {
  readonly tab: Tab;
  readonly thread: EnvironmentThreadShell;
  readonly active: boolean;
  readonly onSelect: () => void;
  readonly onClose: () => void;
  readonly onUnpin: () => void;
  readonly onMenu: (event: MouseEvent) => void;
  readonly renaming: boolean;
  /** The Linear ticket the thread is about, for its priority. */
  readonly ticketId: string | null;
  /** Ends a rename: the new title, or null when cancelled. */
  readonly onRename: (title: string | null) => void;
}) {
  const gt = useGT();
  const { tab, thread, active } = props;
  const { attention, description } = useThreadStatus(thread);
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tabKey(tab),
    disabled: props.renaming,
  });
  return (
    <SharedTooltipTrigger
      label={
        <>
          <div>{thread.title}</div>
          <div className="text-muted-foreground">{description}</div>
        </>
      }
      side="bottom"
      render={
        <div
          role="tab"
          tabIndex={active ? 0 : -1}
          aria-selected={active}
          aria-label={thread.title}
          aria-description={description}
          {...listeners}
          ref={setNodeRef}
          style={{ transform: CSS.Translate.toString(transform), transition }}
          onClick={props.onSelect}
          onAuxClick={(event) => {
            if (event.button === 1 && !tab.pinned) props.onClose();
          }}
          onContextMenu={props.onMenu}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") props.onSelect();
          }}
          className={cn(
            "group/tab relative flex h-7 min-w-0 shrink cursor-default select-none items-center gap-2 rounded-lg border pr-1.5 pl-2.5 text-xs outline-none transition-colors [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            tab.pinned ? "w-40 min-w-24" : "w-52 min-w-28",
            active
              ? "border-foreground/16 bg-foreground/[0.07] text-foreground shadow-xs"
              : "border-foreground/10 text-muted-foreground hover:border-foreground/16 hover:bg-foreground/5 hover:text-foreground",
            isDragging && "z-10 bg-background shadow-md",
          )}
        />
      }
    >
      <ThreadLeadGlyph thread={thread} ticketId={props.ticketId} />
      {props.renaming ? (
        <TabRename title={thread.title} onDone={props.onRename} />
      ) : (
        <span className="min-w-0 flex-1 truncate">{thread.title}</span>
      )}
      <ThreadAttentionDot attention={attention} />
      {tab.pinned ? (
        <button
          type="button"
          aria-label={gt`Unpin tab`}
          onClick={(event) => {
            event.stopPropagation();
            props.onUnpin();
          }}
          className="group/pin flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
        >
          <PinIcon className="size-3 group-hover/pin:hidden" />
          <PinOffIcon className="hidden size-3 group-hover/pin:block" />
        </button>
      ) : (
        <button
          type="button"
          aria-label={gt`Close tab`}
          onClick={(event) => {
            event.stopPropagation();
            props.onClose();
          }}
          className={cn(
            "flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 group-hover/tab:opacity-100",
            active && "opacity-100",
          )}
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </SharedTooltipTrigger>
  );
}

function TabRename(props: {
  readonly title: string;
  readonly onDone: (title: string | null) => void;
}) {
  const [draft, setDraft] = useState(props.title);
  return (
    <ThreadRenameInput
      title={draft}
      onTitleChange={setDraft}
      onCommit={() => props.onDone(draft)}
      onCancel={() => props.onDone(null)}
      className={cn("h-5 font-normal text-xs", RENAME_FIELD_CLASS)}
    />
  );
}
