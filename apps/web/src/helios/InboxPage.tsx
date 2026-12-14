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
import {
  HELIOS_INBOX_SCAN_TITLE,
  type HeliosInboxItem,
  type HeliosInboxState,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  Clock3Icon,
  GripVerticalIcon,
  InboxIcon,
  PlusIcon,
  RefreshCwIcon,
  XIcon,
} from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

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
import { IconAction, itemMeta, Notice, RiskBadge, Section } from "./ListParts";
import { playCheer } from "./cheer";
import { RiskIcon, StatusGlyph } from "./StatusIcon";
import { InboxCreateDialog, InboxDetailsDialog } from "./InboxDialogs";
import { SourceIcon, sourceLabel } from "./SourceIcon";
import {
  canTriageInboxItem,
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
    setSelectedId((id) => (id === item.id ? null : id));
    if (cheer) playCheer();
    // Only list rows animate out; a card or a Later row just goes.
    const animates = item.state === "open" && (view === "list" || !isThreadWork(item));
    setLeft(item.id, { item, cheer, gone: !animates });
    void work.then((ok) => {
      if (!ok) setLeft(item.id, null);
    });
  };

  const changeItemState = (item: HeliosInboxItem, state: HeliosInboxState) =>
    leave(item, state === "done", actions.setItemState(item, state));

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

  const row = (item: HeliosInboxItem) => (
    <InboxRow
      key={item.id}
      item={item}
      onOpen={() => setSelectedId(item.id)}
      onOpenThread={() => void actions.openItem(item)}
      onState={(state) => changeItemState(item, state)}
    />
  );
  const sortable = (list: ReadonlyArray<HeliosInboxItem>) => (
    <SortableList ids={list.map((item) => item.id)} onDragEnd={onDragEnd(list)}>
      {list.map((item) => (
        <SortableRow key={item.id} id={item.id}>
          <LeavingRow
            left={leaving.get(item.id)}
            onGone={(left) => setLeft(item.id, { ...left, gone: true })}
          >
            {row(item)}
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
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex w-full flex-col gap-4 px-2 pt-3 pb-10 [--helios-inbox-row-height:3rem] sm:gap-5 sm:px-4 sm:[--helios-inbox-row-height:2.5rem] [&>section]:overflow-hidden [&>section]:rounded-lg [&>section]:border [&>section]:border-border/65">
          {actions.notice === null ? null : <Notice tone="error">{actions.notice}</Notice>}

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
                {scanTask === null && lastScan === null ? null : (
                  <span className="hidden items-center gap-2 px-1 font-normal text-muted-foreground sm:flex">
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
                )}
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
                <Button
                  size="compact"
                  variant="ghost"
                  disabled={environmentId === null}
                  onClick={() => setCreating(true)}
                >
                  <PlusIcon />
                  {gt`Add to Inbox`}
                </Button>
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
            {later.map(row)}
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
            : {
                onStartThread: () => {
                  if (actions.startThread === null) return false;
                  leave(selected, false, actions.startThread(selected));
                  return true;
                },
              })}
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
          onState={(state) => changeItemState(selected, state)}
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
        className="absolute start-px top-1/2 z-10 -translate-y-1/2 cursor-grab rounded-sm text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <GripVerticalIcon className="size-3.5" />
      </button>
      {props.children}
    </div>
  );
}

function InboxRow(props: {
  readonly item: HeliosInboxItem;
  readonly onOpen: () => void;
  readonly onOpenThread: () => void;
  readonly onState: (state: HeliosInboxState) => void;
}) {
  const gt = useGT();
  const { item } = props;
  const descriptionId = useId();
  const summary = item.decision ?? item.summary ?? item.quote ?? item.action;
  const description = summary === item.title ? null : summary;
  const canTriage = canTriageInboxItem(item);
  const later = item.state === "later";
  return (
    <div className="group/inbox-row grid h-(--helios-inbox-row-height) grid-cols-[minmax(0,1fr)_auto] border-b border-border/45 bg-background focus-within:bg-accent/35 hover:bg-accent/35">
      <button
        type="button"
        aria-label={item.title}
        aria-describedby={description ? descriptionId : undefined}
        onClick={props.onOpen}
        className="grid h-full min-w-0 cursor-pointer grid-cols-1 content-center gap-0.5 ps-4 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-[clamp(7rem,34%,23rem)_minmax(0,1fr)] sm:items-center sm:gap-3"
      >
        <span className={cn("flex min-w-0 items-center gap-2", !description && "col-span-full")}>
          <SourceIcon source={item.source} className="size-3.5" />
          <span className="truncate font-medium" dir="auto">
            {item.title}
          </span>
          {item.risk == null ? null : <RiskIcon risk={item.risk} />}
        </span>
        {description ? (
          <span
            id={descriptionId}
            className="truncate text-muted-foreground max-sm:ps-5.5 max-sm:text-xs"
            dir="auto"
          >
            {description}
          </span>
        ) : null}
      </button>
      <div className="pointer-events-none flex w-27 items-center justify-end gap-0.5 pe-1 opacity-0 transition-opacity group-focus-within/inbox-row:pointer-events-auto group-focus-within/inbox-row:opacity-100 group-hover/inbox-row:pointer-events-auto group-hover/inbox-row:opacity-100 sm:w-24 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
        {canTriage ? (
          <>
            <IconAction
              label={gt`Dismiss`}
              tooltip={gt`Dismiss`}
              onClick={() => props.onState("dismissed")}
            >
              <XIcon />
            </IconAction>
            <IconAction
              label={later ? gt`Move to Inbox` : gt`Later`}
              tooltip={later ? gt`Move to Inbox` : gt`Later`}
              onClick={() => props.onState(later ? "open" : "later")}
            >
              {later ? <InboxIcon /> : <Clock3Icon />}
            </IconAction>
            <IconAction label={gt`Done`} tooltip={gt`Done`} onClick={() => props.onState("done")}>
              <CheckIcon />
            </IconAction>
          </>
        ) : (
          <IconAction
            label={gt`Open thread`}
            tooltip={gt`Open thread`}
            onClick={props.onOpenThread}
          >
            <ArrowUpRightIcon />
          </IconAction>
        )}
      </div>
    </div>
  );
}

function InboxCard({
  item,
  thread,
  onOpen,
}: {
  readonly item: HeliosInboxItem;
  /** The title of the thread the item belongs to, when Helios has it. */
  readonly thread?: string | undefined;
  readonly onOpen: (id: string) => void;
}) {
  const gt = useGT();
  const summary = item.decision ?? item.summary ?? item.quote;
  const meta =
    thread === undefined || thread === item.title
      ? itemMeta(item, gt`Urgent`)
      : [thread, timeAgo(item.at)].join(" · ");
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
      <InboxCard item={item} thread={props.threadTitle(item)} onOpen={props.onOpen} />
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
