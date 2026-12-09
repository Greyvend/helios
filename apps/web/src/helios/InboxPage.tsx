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
import { useEffect, useEffectEvent, useState, type KeyboardEvent, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { SidebarInset } from "~/components/ui/sidebar";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useQuietThreadShell, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { itemMeta, Notice, RiskBadge, Section } from "./ListParts";
import { InboxCreateDialog, InboxDetailsDialog } from "./InboxDialogs";
import { SourceIcon, sourceLabel } from "./SourceIcon";
import {
  clockTime,
  heliosInboxCreate,
  isThreadWork,
  heliosInboxLive,
  readInboxOrder,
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
  // The item whose new thread Home is starting; its thread opens once Home links it.
  const [awaitingId, setAwaitingId] = useState<string | null>(null);
  const items = inbox.data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId);
  const linked = items.find((item) => item.id === awaitingId && item.threadId !== null);
  const linkedThreadId = linked?.threadId ?? null;
  // Opening the thread leaves this page, which drops awaitingId with it.
  const openLinked = useEffectEvent(() => {
    if (linked !== undefined) void actions.openItem(linked);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Home links the new thread later, through the live inbox
  useEffect(() => {
    if (linkedThreadId !== null) openLinked();
  }, [linkedThreadId]);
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
          <InboxEntry item={item} thread={threadTitle(item)} onOpen={setSelectedId} />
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
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
          <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{gt`To-do`}</h1>
            <Button size="sm" disabled={environmentId === null} onClick={() => setCreating(true)}>
              <PlusIcon />
              {gt`Add to Inbox`}
            </Button>
          </header>

          {actions.notice === null ? null : <Notice tone="error">{actions.notice}</Notice>}

          <section className="space-y-2" aria-labelledby="helios-todo-waiting">
            <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
              <h2 id="helios-todo-waiting" className="flex items-center gap-2 text-sm font-medium">
                {gt`Waiting on you`}
                <span className="text-xs text-muted-foreground tabular-nums">{waiting.length}</span>
              </h2>
              {waiting.length > 1 ? (
                <ToggleGroup
                  aria-label={gt`Waiting on you view`}
                  variant="segmented"
                  value={[view]}
                  onValueChange={(next) => {
                    if (next[0] === "list" || next[0] === "cards") changeView(next[0]);
                  }}
                >
                  <Toggle value="list">{gt({ context: "view mode" })`List`}</Toggle>
                  <Toggle value="cards">{gt({ context: "view mode" })`Cards`}</Toggle>
                </ToggleGroup>
              ) : null}
            </div>
            {waiting.length === 0 ? (
              <p className="py-3 text-muted-foreground text-sm">{gt`No thread waits on you.`}</p>
            ) : view === "cards" ? (
              <CardStack
                items={waiting}
                index={Math.min(cardIndex, waiting.length - 1)}
                onIndex={setCardIndex}
                onOpen={setSelectedId}
                threadTitle={threadTitle}
              />
            ) : (
              <div className="flex flex-col gap-px rounded-xl bg-muted/40 p-0.5">
                {sortable(waiting)}
              </div>
            )}
          </section>

          <section className="space-y-2" aria-labelledby="helios-todo-inbox">
            <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 id="helios-todo-inbox" className="flex items-center gap-2 text-sm font-medium">
                  {gt`Inbox`}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {incoming.length}
                  </span>
                </h2>
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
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
              </div>
              {scanTask === null ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={scanning}
                  onClick={() => void scanNow()}
                >
                  <RefreshCwIcon className={cn(scanning && "animate-spin")} />
                  {gt`Scan now`}
                </Button>
              )}
            </div>
            {scanTask?.lastRunStatus === "failed" ? (
              <Notice tone="error">
                {gt`The last scan failed: ${{ error: scanTask.lastRunError ?? "" }}`}
              </Notice>
            ) : null}
            {failedSources.length === 0 ? null : (
              <Notice tone="error">
                {failedSources
                  .map(
                    (source) =>
                      gt`${{ source: sourceLabel(source.source) }} was not read: ${{ error: source.error ?? gt`unknown error` }}`,
                  )
                  .join(" · ")}
              </Notice>
            )}
            {incoming.length === 0 ? (
              <p className="py-3 text-muted-foreground text-sm">{gt`Nothing new from your sources.`}</p>
            ) : (
              <div className="flex flex-col gap-px">{sortable(incoming)}</div>
            )}
          </section>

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
          actions.orchestrator === null
            ? {}
            : {
                onStartThread: async () => {
                  const sent = await actions.answerItem(selected, { thread: true });
                  if (sent) {
                    setAwaitingId(selected.id);
                    toastManager.add({
                      type: "info",
                      title: gt`Home is starting a thread`,
                      description: gt`It opens here when it is ready.`,
                    });
                  }
                  return sent;
                },
              })}
          {...(selectedThread === undefined
            ? {}
            : {
                onReply: async (text: string) => {
                  const done = await actions.answerThread(selectedThread, { text });
                  if (done === "open") void actions.openItem(selected);
                  return done !== false;
                },
              })}
          onState={(state) => {
            actions.setItemState(selected, state);
            setSelectedId(null);
          }}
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

function SortableRow(props: { readonly id: string; readonly children: ReactNode }) {
  const gt = useGT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("group/row relative rounded-lg", isDragging && "z-10 bg-background shadow-lg")}
    >
      <button
        type="button"
        aria-label={gt`Drag to reorder`}
        className="absolute top-2.5 left-0.5 z-10 cursor-grab text-muted-foreground opacity-0 group-hover/row:opacity-100 active:cursor-grabbing"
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
  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className={cn(
        "flex w-full items-start gap-3 rounded-lg text-start hover:bg-accent focus-visible:outline-ring",
        card ? "border p-6" : "py-2 pr-2 pl-5",
      )}
    >
      <SourceIcon source={item.source} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{item.title}</span>
        <span className="block truncate text-muted-foreground text-xs">
          {thread === undefined || thread === item.title
            ? itemMeta(item, gt`Urgent`)
            : [thread, timeAgo(item.at)].join(" · ")}
        </span>
        {summary === null ? null : (
          <span className="line-clamp-2 text-muted-foreground text-xs">{summary}</span>
        )}
      </span>
      {item.risk == null ? null : <RiskBadge risk={item.risk} />}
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
