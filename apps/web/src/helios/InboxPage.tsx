import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { HELIOS_INBOX_SCAN_TITLE, type HeliosInboxItem } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { GripVerticalIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useQuietThreadShell, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { itemMeta, Notice, RiskBadge, ROW_LINK_CLASS, Section } from "./ListParts";
import { playCheer } from "./cheer";
import { RiskIcon, StatusGlyph } from "./StatusIcon";
import { InboxCreateDialog, InboxDetailsDialog } from "./InboxDialogs";
import { SourceIcon, sourceLabel } from "./SourceIcon";
import {
  clockTime,
  heliosInboxCreate,
  isThreadWork,
  heliosInboxLive,
  readInboxOrder,
  shortAge,
  timeAgo,
  urgencyScore,
  writeInboxOrder,
} from "./state";
import { useInboxActions } from "./useInboxActions";

const VIEW_KEY = "helios:inbox-view";

function readView(): "list" | "cards" {
  try {
    return localStorage.getItem(VIEW_KEY) === "cards" ? "cards" : "list";
  } catch {
    return "list";
  }
}

export function InboxPage() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const tasks = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const runNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "helios inbox scan now",
  });
  const actions = useInboxActions();
  const threads = useQuietThreadShells();
  const [view, setView] = useState(readView);
  const [cardIndex, setCardIndex] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [order, setOrder] = useState(readInboxOrder);

  const create = useAtomCommand(heliosInboxCreate, { label: "helios inbox create" });
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<ReadonlyMap<string, Leaving>>(new Map());
  // An acted-on item leaves at once and stays hidden until the server's copy changes. While its
  // row animates out it keeps its place, even once the server has dropped it.
  const served = inbox.data?.items ?? [];
  const items = [
    ...served.flatMap((item) => {
      const left = leaving.get(item.id);
      if (left === undefined) return [item];
      if (!left.gone) return [left.item];
      return left.item.updatedAt === item.updatedAt ? [] : [item];
    }),
    ...[...leaving.values()]
      .filter((left) => !left.gone && !served.some((item) => item.id === left.item.id))
      .map((left) => left.item),
  ];
  const selected = items.find((item) => item.id === selectedId);
  const selectedThread =
    selected?.threadId == null
      ? undefined
      : threads.find((thread) => thread.id === selected.threadId);
  const lastScan = inbox.data?.lastScan ?? null;
  const later = items.filter((item) => item.state === "later");
  const scanTask =
    tasks.data?.tasks.find((task) => task.enabled && task.title === HELIOS_INBOX_SCAN_TITLE) ??
    null;
  const scanThread = useQuietThreadShell(
    environmentId === null || scanTask?.threadId == null
      ? null
      : { environmentId, threadId: scanTask.threadId },
  );
  const failedSources = lastScan?.sources.filter((source) => !source.ok) ?? [];
  const scoreOf = (item: HeliosInboxItem) => order[item.id] ?? urgencyScore(item.tier, item.at);
  const open = items
    .filter((item) => item.state === "open")
    .toSorted((a, b) => scoreOf(a) - scoreOf(b));
  // Thread work first: decisions Helios threads wait on. The sources' items come below.
  const waiting = open.filter(isThreadWork);
  const incoming = open.filter((item) => !isThreadWork(item));
  const threadTitle = (item: HeliosInboxItem) =>
    item.threadId === null
      ? undefined
      : threads.find((thread) => thread.id === item.threadId)?.title;

  const setLeft = (id: string, left: Leaving | null) =>
    setLeaving((current) => {
      const next = new Map(current);
      if (left === null) next.delete(id);
      else next.set(id, left);
      return next;
    });

  /** Takes the item off the list now; the server catches up behind it, and a failure brings it back. */
  const leave = (item: HeliosInboxItem, cheer: boolean, work: Promise<boolean>) => {
    setSelectedId(null);
    if (cheer) playCheer();
    // Only list rows animate out; a card or a Later row just goes.
    const animates = item.state === "open" && (view === "list" || !isThreadWork(item));
    setLeft(item.id, { item, cheer, gone: !animates });
    void work.then((ok) => {
      if (!ok) setLeft(item.id, null);
    });
  };

  const changeView = (next: "list" | "cards") => {
    setView(next);
    setCardIndex(0);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Private windows refuse storage; the view still switches for this visit.
    }
  };

  const onDragEnd = (list: ReadonlyArray<HeliosInboxItem>) => (event: DragEndEvent) => {
    const from = list.findIndex((item) => item.id === event.active.id);
    const to = list.findIndex((item) => item.id === event.over?.id);
    const moved = list[from];
    if (moved === undefined || to < 0 || from === to) return;
    const rest = list.filter((_, index) => index !== from);
    const before = rest[to - 1];
    const after = rest[to];
    const score =
      before === undefined
        ? after === undefined
          ? 0
          : scoreOf(after) - 1
        : after === undefined
          ? scoreOf(before) + 1
          : (scoreOf(before) + scoreOf(after)) / 2;
    setOrder(
      writeInboxOrder({ ...order, [moved.id]: score }, new Set(open.map((item) => item.id))),
    );
  };

  const sortable = (list: ReadonlyArray<HeliosInboxItem>) => (
    <SortableList ids={list.map((item) => item.id)} onDragEnd={onDragEnd(list)}>
      {list.map((item) => (
        <SortableRow key={item.id} id={item.id}>
          <LeavingRow
            left={leaving.get(item.id)}
            onGone={(left) => setLeft(item.id, { ...left, gone: true })}
          >
            <InboxEntry item={item} thread={threadTitle(item)} onOpen={setSelectedId} />
          </LeavingRow>
        </SortableRow>
      ))}
    </SortableList>
  );

  const scanNow = async () => {
    if (environmentId === null || scanTask === null) return;
    setScanning(true);
    // A manual scan runs the job's own prompt in its thread, marked so it can skip the off-hours rule.
    if (scanThread !== null) {
      await actions.sendTo(scanThread, `Manual run: Serge pressed Scan now.\n\n${scanTask.prompt}`);
    } else await runNow({ environmentId, input: { id: scanTask.id } });
    setScanning(false);
  };

  return (
    <SidebarInset {...workspaceAreaProps("inbox", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">{gt`To-do`}</h1>
        <span className="text-muted-foreground text-xs tabular-nums">{waiting.length}</span>
        <Button
          size="xs"
          variant="outline"
          className="ml-auto"
          disabled={environmentId === null}
          onClick={() => setCreating(true)}
        >
          <PlusIcon />
          {gt`Add to Inbox`}
        </Button>
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex w-full flex-col pb-10">
          {actions.notice === null ? null : (
            <div className="p-3">
              <Notice tone="error">{actions.notice}</Notice>
            </div>
          )}

          <Section
            title={gt`Waiting on you`}
            count={waiting.length}
            empty={gt`No thread waits on you.`}
            {...(waiting.length > 1
              ? {
                  actions: (
                    <ToggleGroup
                      aria-label={gt`Waiting on you view`}
                      variant="segmented"
                      size="xs"
                      value={[view]}
                      onValueChange={(next) => {
                        if (next[0] === "list" || next[0] === "cards") changeView(next[0]);
                      }}
                    >
                      <Toggle value="list">{gt({ context: "view mode" })`List`}</Toggle>
                      <Toggle value="cards">{gt({ context: "view mode" })`Cards`}</Toggle>
                    </ToggleGroup>
                  ),
                }
              : {})}
          >
            {view === "cards" ? (
              <div className="p-3">
                <CardStack
                  items={waiting}
                  index={Math.min(cardIndex, waiting.length - 1)}
                  onIndex={setCardIndex}
                  onOpen={setSelectedId}
                  threadTitle={threadTitle}
                />
              </div>
            ) : (
              sortable(waiting)
            )}
          </Section>

          <Section
            title={gt`Inbox`}
            count={incoming.length}
            empty={gt`Nothing new from your sources.`}
            actions={
              <>
                <span className="flex items-center gap-2 font-normal text-muted-foreground">
                  <span>
                    {lastScan === null
                      ? gt`Never refreshed`
                      : gt`Refreshed ${{ time: clockTime(lastScan.at) }}`}
                  </span>
                  {lastScan?.sources
                    .filter((source) => source.source !== "claude")
                    .map((source) => (
                      <span
                        key={source.source}
                        className={cn(
                          "inline-flex items-center",
                          !source.ok && "opacity-40 grayscale",
                        )}
                      >
                        <SourceIcon source={source.source} className="size-3.5" />
                      </span>
                    ))}
                </span>
                {scanTask === null ? null : (
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    disabled={scanning}
                    onClick={() => void scanNow()}
                  >
                    <RefreshCwIcon className={cn(scanning && "animate-spin")} />
                    {gt`Scan now`}
                  </Button>
                )}
              </>
            }
          >
            {scanTask?.lastRunStatus === "failed" ? (
              <div className="px-3 pt-2">
                <Notice tone="error">
                  {gt`The last scan failed: ${{ error: scanTask.lastRunError ?? "" }}`}
                </Notice>
              </div>
            ) : null}
            {failedSources.length === 0 ? null : (
              <div className="px-3 pt-2">
                <Notice tone="error">
                  {failedSources
                    .map(
                      (source) =>
                        gt`${{ source: sourceLabel(source.source) }} was not read: ${{ error: source.error ?? gt`unknown error` }}`,
                    )
                    .join(" · ")}
                </Notice>
              </div>
            )}
            {sortable(incoming)}
          </Section>

          <Section title={gt`Later`} count={later.length} muted>
            {later.map((item) => (
              <InboxEntry
                key={item.id}
                item={item}
                thread={threadTitle(item)}
                onOpen={setSelectedId}
              />
            ))}
          </Section>
        </div>
      </div>
      {creating ? (
        <InboxCreateDialog
          onClose={() => setCreating(false)}
          onSave={async (input) =>
            environmentId !== null && (await create({ environmentId, input }))._tag === "Success"
          }
        />
      ) : null}
      {selected === undefined ? null : (
        <InboxDetailsDialog
          key={selected.id}
          item={selected}
          threadTitle={selectedThread?.title}
          onClose={() => setSelectedId(null)}
          onOpenThread={() => {
            setSelectedId(null);
            void actions.openItem(selected);
          }}
          {...(selected.threadId !== null ||
          selected.source === "claude" ||
          actions.startThread === null
            ? {}
            : { onStartThread: () => actions.startThread?.(selected) ?? false })}
          {...(selectedThread === undefined
            ? {}
            : {
                onReply: async (text: string) => {
                  if (selectedThread.hasPendingUserInput) {
                    void actions.openItem(selected);
                    return true;
                  }
                  leave(
                    selected,
                    true,
                    actions.answerThread(selectedThread, { text }).then((done) => done !== false),
                  );
                  return true;
                },
              })}
          onState={(state) =>
            leave(selected, state === "done", actions.setItemState(selected, state))
          }
        />
      )}
    </SidebarInset>
  );
}

function SortableList(props: {
  readonly ids: ReadonlyArray<string>;
  readonly onDragEnd: (event: DragEndEvent) => void;
  readonly children: ReactNode;
}) {
  // A small move before dragging starts keeps clicks on the row's buttons working.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragEnd={props.onDragEnd}
    >
      <SortableContext items={[...props.ids]} strategy={verticalListSortingStrategy}>
        {props.children}
      </SortableContext>
    </DndContext>
  );
}

type Leaving = {
  /** The item as it was when Serge acted, so the row keeps its place while it animates out. */
  readonly item: HeliosInboxItem;
  /** Done or answered: the row cheers on its way out. */
  readonly cheer: boolean;
  readonly gone: boolean;
};

/** A row on its way out: a check bursts over it (when cheered), then it slides off and closes up. */
function LeavingRow(props: {
  readonly left: Leaving | undefined;
  readonly onGone: (left: Leaving) => void;
  readonly children: ReactNode;
}) {
  const { left } = props;
  if (left === undefined) return props.children;
  return (
    <div
      inert
      className={left.cheer ? "helios-leave-cheer" : "helios-leave"}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) props.onGone(left);
      }}
    >
      {left.cheer ? (
        <span aria-hidden className="helios-cheer-burst">
          <StatusGlyph status="done" className="size-4" />
        </span>
      ) : null}
      {props.children}
    </div>
  );
}

function SortableRow(props: { readonly id: string; readonly children: ReactNode }) {
  const gt = useGT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("group/row relative", isDragging && "z-10 bg-background shadow-lg")}
    >
      <button
        type="button"
        aria-label={gt`Drag to reorder`}
        className="absolute top-2.5 left-0 z-10 cursor-grab text-muted-foreground opacity-0 group-hover/row:opacity-100 active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <GripVerticalIcon className="size-3.5" />
      </button>
      {props.children}
    </div>
  );
}

function InboxEntry({
  item,
  thread,
  onOpen,
  card,
}: {
  readonly item: HeliosInboxItem;
  /** The title of the thread the item belongs to, when Helios has it. */
  readonly thread?: string | undefined;
  readonly onOpen: (id: string) => void;
  readonly card?: boolean;
}) {
  const gt = useGT();
  const summary = item.decision ?? item.summary ?? item.quote;
  const meta =
    thread === undefined || thread === item.title
      ? itemMeta(item, gt`Urgent`)
      : [thread, timeAgo(item.at)].join(" · ");
  if (card) {
    return (
      <button
        type="button"
        onClick={() => onOpen(item.id)}
        className="flex w-full items-start gap-3 rounded-lg border p-6 text-start hover:bg-accent/50 focus-visible:outline-ring"
      >
        <SourceIcon source={item.source} className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{item.title}</span>
          <span className="block truncate text-muted-foreground text-xs">{meta}</span>
          {summary === null ? null : (
            <span className="line-clamp-2 text-muted-foreground text-xs">{summary}</span>
          )}
        </span>
        {item.risk == null ? null : <RiskBadge risk={item.risk} />}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className={cn(
        "flex h-9 w-full items-center gap-2.5 pr-2 pl-3 text-start text-sm",
        ROW_LINK_CLASS,
      )}
    >
      <RiskIcon risk={item.risk ?? null} />
      <SourceIcon source={item.source} className="size-3.5 shrink-0" />
      <span className="min-w-0 shrink truncate">{item.title}</span>
      <span className="min-w-0 flex-1 basis-0 truncate text-muted-foreground">{summary ?? ""}</span>
      <span className="max-w-56 shrink-0 truncate text-muted-foreground text-xs">
        {thread === undefined || thread === item.title
          ? [item.tier === 0 ? gt`Urgent` : null, sourceLabel(item.source), item.who]
              .filter(Boolean)
              .join(" · ")
          : thread}
      </span>
      <span className="w-9 shrink-0 text-end text-muted-foreground text-xs tabular-nums">
        {shortAge(item.at)}
      </span>
    </button>
  );
}

function CardStack(props: {
  readonly items: ReadonlyArray<HeliosInboxItem>;
  readonly index: number;
  readonly onIndex: (index: number) => void;
  readonly onOpen: (id: string) => void;
  readonly threadTitle: (item: HeliosInboxItem) => string | undefined;
}) {
  const gt = useGT();
  const item = props.items[props.index];
  if (item === undefined) return null;
  const move = (offset: number) =>
    props.onIndex((props.index + offset + props.items.length) % props.items.length);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "j" || event.key === "ArrowRight") move(1);
    else if (event.key === "k" || event.key === "ArrowLeft") move(-1);
    else return;
    event.preventDefault();
  };
  return (
    <div className="space-y-3" onKeyDown={onKeyDown}>
      <InboxEntry item={item} thread={props.threadTitle(item)} onOpen={props.onOpen} card />
      <div className="flex items-center justify-center gap-3">
        <Button variant="ghost" onClick={() => move(-1)}>
          {gt`Previous`}
        </Button>
        <span className="text-muted-foreground text-xs">
          {gt`${{ current: props.index + 1 }} of ${{ total: props.items.length }}`}
        </span>
        <Button variant="ghost" onClick={() => move(1)}>
          {gt`Next`}
        </Button>
      </div>
    </div>
  );
}
