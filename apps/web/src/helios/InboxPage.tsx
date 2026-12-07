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
  HELIOS_SCAN_PROMPT,
  type HeliosInboxItem,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { GripVerticalIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useQuietThreadShell } from "~/state/entities";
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
  heliosInboxLive,
  readInboxOrder,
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
  const [view, setView] = useState(readView);
  const [cardIndex, setCardIndex] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [order, setOrder] = useState(readInboxOrder);

  const create = useAtomCommand(heliosInboxCreate, { label: "helios inbox create" });
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const items = inbox.data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId);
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

  const changeView = (next: "list" | "cards") => {
    setView(next);
    setCardIndex(0);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Private windows refuse storage; the view still switches for this visit.
    }
  };

  const onDragEnd = (event: DragEndEvent) => {
    const from = open.findIndex((item) => item.id === event.active.id);
    const to = open.findIndex((item) => item.id === event.over?.id);
    const moved = open[from];
    if (moved === undefined || to < 0 || from === to) return;
    const rest = open.filter((_, index) => index !== from);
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

  const scanNow = async () => {
    if (environmentId === null || scanTask === null) return;
    setScanning(true);
    // A manual scan goes to the scan's own thread so it can skip the off-hours rule.
    if (scanThread !== null) await actions.sendTo(scanThread, HELIOS_SCAN_PROMPT);
    else await runNow({ environmentId, input: { id: scanTask.id } });
    setScanning(false);
  };

  return (
    <SidebarInset {...workspaceAreaProps("inbox", 1)} className="h-dvh min-h-0 overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6">
          <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{gt("Inbox")}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>
                  {lastScan === null
                    ? gt("Never refreshed")
                    : gt("Refreshed {time}", { time: clockTime(lastScan.at) })}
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
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {scanTask === null ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={scanning}
                  onClick={() => void scanNow()}
                >
                  <RefreshCwIcon className={cn(scanning && "animate-spin")} />
                  {gt("Scan now")}
                </Button>
              )}
              <Button size="sm" disabled={environmentId === null} onClick={() => setCreating(true)}>
                <PlusIcon />
                {gt("Add to Inbox")}
              </Button>
            </div>
          </header>

          {scanTask?.lastRunStatus === "failed" ? (
            <Notice tone="error">
              {gt("The last scan failed: {error}", { error: scanTask.lastRunError ?? "" })}
            </Notice>
          ) : null}
          {failedSources.length === 0 ? null : (
            <Notice tone="error">
              {failedSources
                .map((source) =>
                  gt("{source} was not read: {error}", {
                    source: sourceLabel(source.source),
                    error: source.error ?? gt("unknown error"),
                  }),
                )
                .join(" · ")}
            </Notice>
          )}
          {actions.notice === null ? null : <Notice tone="error">{actions.notice}</Notice>}

          {open.length > 0 ? (
            <section className="space-y-2" aria-labelledby="helios-inbox-queue">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="helios-inbox-queue" className="flex items-center gap-2 text-sm font-medium">
                  {gt("Waiting on you")}
                  <span className="text-xs text-muted-foreground tabular-nums">{open.length}</span>
                </h2>
                <ToggleGroup
                  aria-label={gt("Inbox view")}
                  variant="segmented"
                  value={[view]}
                  onValueChange={(next) => {
                    if (next[0] === "list" || next[0] === "cards") changeView(next[0]);
                  }}
                >
                  <Toggle value="list">{gt("List", { $context: "view mode" })}</Toggle>
                  <Toggle value="cards">{gt("Cards", { $context: "view mode" })}</Toggle>
                </ToggleGroup>
              </div>
              {view === "cards" ? (
                <CardStack
                  items={open}
                  index={Math.min(cardIndex, open.length - 1)}
                  onIndex={setCardIndex}
                  onOpen={setSelectedId}
                />
              ) : (
                <div className="divide-y divide-border border-y">
                  <SortableList ids={open.map((item) => item.id)} onDragEnd={onDragEnd}>
                    {open.map((item) => (
                      <SortableRow key={item.id} id={item.id}>
                        <InboxEntry item={item} onOpen={setSelectedId} />
                      </SortableRow>
                    ))}
                  </SortableList>
                </div>
              )}
            </section>
          ) : null}
          {view === "list" || open.length === 0 ? (
            <Section title={gt("Later")} count={later.length} muted>
              {later.map((item) => (
                <InboxEntry key={item.id} item={item} onOpen={setSelectedId} />
              ))}
            </Section>
          ) : null}
          {open.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground text-sm">
              {gt("Nothing waits on you.")}
            </p>
          ) : null}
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
          onClose={() => setSelectedId(null)}
          onOpenThread={() => {
            setSelectedId(null);
            void actions.openItem(selected);
          }}
          {...(selected.threadId !== null ||
          selected.source === "claude" ||
          actions.orchestrator === null
            ? {}
            : { onStartThread: () => actions.answerItem(selected, { thread: true }) })}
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
      className={cn("group/row relative bg-background", isDragging && "z-10 shadow-lg")}
    >
      <button
        type="button"
        aria-label={gt("Drag to reorder")}
        className="absolute top-3 left-0.5 z-10 cursor-grab text-muted-foreground opacity-0 group-hover/row:opacity-100 active:cursor-grabbing"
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
  onOpen,
  card,
}: {
  readonly item: HeliosInboxItem;
  readonly onOpen: (id: string) => void;
  readonly card?: boolean;
}) {
  const gt = useGT();
  const summary = item.summary ?? item.quote;
  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className={cn(
        "flex w-full items-start gap-3 bg-background text-start hover:bg-accent focus-visible:outline-ring",
        card ? "rounded-xl border p-6" : "py-2.5 pr-3 pl-5",
      )}
    >
      <SourceIcon source={item.source} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{item.title}</span>
        <span className="block text-muted-foreground text-xs">{itemMeta(item, gt("Urgent"))}</span>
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
      <InboxEntry item={item} onOpen={props.onOpen} card />
      <div className="flex items-center justify-center gap-3">
        <Button variant="ghost" onClick={() => move(-1)}>
          {gt("Previous")}
        </Button>
        <span className="text-muted-foreground text-xs">
          {gt("{current} of {total}", { current: props.index + 1, total: props.items.length })}
        </span>
        <Button variant="ghost" onClick={() => move(1)}>
          {gt("Next")}
        </Button>
      </div>
    </div>
  );
}
