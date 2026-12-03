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
import type { HeliosInboxItem, HeliosInboxState } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ClockIcon,
  ExternalLinkIcon,
  GripVerticalIcon,
  MessageSquarePlusIcon,
  MessageSquareReplyIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useQuietThreadShell } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  GoButton,
  InboxItemRow,
  itemMeta,
  Notice,
  ReplyBox,
  RiskBadge,
  Section,
} from "./ListParts";
import { SourceIcon, sourceLabel } from "./SourceIcon";
import { clockTime, heliosInboxLive, readInboxOrder, urgencyScore, writeInboxOrder } from "./state";
import { type InboxAnswer, useInboxActions } from "./useInboxActions";

/** The scheduled task the orchestrator creates to fill the inbox. */
export const INBOX_SCAN_TASK_TITLE = "Helios inbox scan";
const VIEW_KEY = "helios:inbox-view";
const MANUAL_SCAN_PROMPT =
  "Run the Helios inbox scan in CLAUDE.md. Manual run: Serge pressed Scan now, so skip the off-hours rule.";

/** Threads waiting on the user live under Threads, not here. */
export const isInboxItem = (item: HeliosInboxItem) => item.source !== "claude";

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

  const items = (inbox.data?.items ?? []).filter(isInboxItem);
  const lastScan = inbox.data?.lastScan ?? null;
  const later = items.filter((item) => item.state === "later");
  const scanTask = tasks.data?.tasks.find((task) => task.title === INBOX_SCAN_TASK_TITLE) ?? null;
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
    if (scanThread !== null) await actions.sendTo(scanThread, MANUAL_SCAN_PROMPT);
    else await runNow({ environmentId, input: { id: scanTask.id } });
    setScanning(false);
  };

  return (
    <SidebarInset {...workspaceAreaProps("inbox", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">{gt("Inbox")}</h1>
        <span className="text-muted-foreground text-xs">
          {lastScan === null
            ? gt("Never refreshed")
            : gt("Refreshed {time}", { time: clockTime(lastScan.at) })}
        </span>
        <div className="flex items-center gap-2">
          {lastScan?.sources
            .filter((source) => source.source !== "claude")
            .map((source) => (
              <span
                key={source.source}
                className={cn("inline-flex items-center", !source.ok && "opacity-40 grayscale")}
              >
                <SourceIcon source={source.source} className="size-3.5" />
              </span>
            ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {scanTask === null ? null : (
            <Button size="sm" variant="ghost" disabled={scanning} onClick={() => void scanNow()}>
              <RefreshCwIcon className={cn(scanning && "animate-spin")} />
              {gt("Scan now")}
            </Button>
          )}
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
      </WorkspacePageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-5">
          {scanTask === null ? (
            <Notice>
              {gt("No inbox scan is scheduled yet. Ask the orchestrator to set it up.")}{" "}
              <Link to="/orchestrator" className="underline underline-offset-2">
                {gt("Open the orchestrator")}
              </Link>
            </Notice>
          ) : scanTask.lastRunStatus === "failed" ? (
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

          {view === "cards" ? (
            <CardStack
              items={open}
              index={Math.min(cardIndex, Math.max(open.length - 1, 0))}
              onIndex={setCardIndex}
              onState={actions.setItemState}
              onAnswer={actions.answerItem}
            />
          ) : (
            <>
              <Section title={gt("Waiting on you")} count={open.length}>
                <SortableList ids={open.map((item) => item.id)} onDragEnd={onDragEnd}>
                  {open.map((item) => (
                    <SortableRow key={item.id} id={item.id}>
                      <InboxItemRow
                        item={item}
                        onState={actions.setItemState}
                        onAnswer={actions.answerItem}
                        onOpen={actions.openOrigin}
                      />
                    </SortableRow>
                  ))}
                </SortableList>
              </Section>
              <Section title={gt("Later")} count={later.length} muted>
                {later.map((item) => (
                  <InboxItemRow
                    key={item.id}
                    item={item}
                    onState={actions.setItemState}
                    onAnswer={actions.answerItem}
                    onOpen={actions.openOrigin}
                  />
                ))}
              </Section>
              {open.length === 0 ? (
                <p className="py-10 text-center text-muted-foreground text-sm">
                  {gt("Nothing waits on you.")}
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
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

function CardStack(props: {
  readonly items: ReadonlyArray<HeliosInboxItem>;
  readonly index: number;
  readonly onIndex: (index: number) => void;
  readonly onState: (item: HeliosInboxItem, state: HeliosInboxState) => void;
  readonly onAnswer: (item: HeliosInboxItem, answer: InboxAnswer) => Promise<boolean>;
}) {
  const gt = useGT();
  const [replying, setReplying] = useState(false);
  const item = props.items[props.index];
  if (item === undefined) {
    return (
      <p className="py-16 text-center text-muted-foreground text-sm">
        {gt("Nothing waits on you.")}
      </p>
    );
  }
  const next = () => props.onIndex((props.index + 1) % props.items.length);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (replying) return;
    if (event.key === "j" || event.key === "ArrowRight") next();
    else if (event.key === "k" || event.key === "ArrowLeft")
      props.onIndex((props.index - 1 + props.items.length) % props.items.length);
    // A red decision takes a click on Go and its confirm, never a stray key.
    else if (event.key === "g" && item.risk !== "high") void props.onAnswer(item, { go: true });
    else if (event.key === "r") setReplying(true);
    else if (event.key === "t") void props.onAnswer(item, { thread: true });
    else if (event.key === "d") props.onState(item, "done");
    else if (event.key === "l") props.onState(item, "later");
    else return;
    event.preventDefault();
  };

  return (
    <div
      className="flex flex-col items-center gap-3 outline-hidden"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div className="text-muted-foreground text-xs tabular-nums">
        {gt("{current} of {total}", { current: props.index + 1, total: props.items.length })}
      </div>
      <div className="w-full rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <SourceIcon source={item.source} />
          <span className="truncate">{itemMeta(item, gt("Urgent"))}</span>
          {item.risk == null ? null : <RiskBadge risk={item.risk} />}
        </div>
        <h2 className="mt-3 text-lg leading-snug">{item.title}</h2>
        {item.quote === null ? null : (
          <blockquote className="mt-3 border-l-2 pl-3 text-muted-foreground text-sm">
            {item.quote}
          </blockquote>
        )}
        {replying ? (
          <ReplyBox
            onSend={(text) => props.onAnswer(item, { text })}
            onClose={() => setReplying(false)}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <GoButton size="default" risk={item.risk} onGo={() => props.onAnswer(item, { go: true })} />
        <Button variant="outline" onClick={() => setReplying(true)}>
          <MessageSquareReplyIcon />
          {gt("Reply")}
        </Button>
        <Button variant="outline" onClick={() => void props.onAnswer(item, { thread: true })}>
          <MessageSquarePlusIcon />
          {gt("Start a thread")}
        </Button>
        {item.url === null ? null : (
          <Button variant="outline" render={<a href={item.url} target="_blank" rel="noreferrer" />}>
            <ExternalLinkIcon />
            {gt("Open")}
          </Button>
        )}
        <Button variant="outline" onClick={() => props.onState(item, "later")}>
          <ClockIcon />
          {gt("Later")}
        </Button>
        <Button variant="outline" onClick={() => props.onState(item, "done")}>
          <CheckIcon />
          {gt("Done")}
        </Button>
        <Button variant="ghost" onClick={next}>
          {gt("Skip")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        {gt("Keys: g go, r reply, t start a thread, j/k move, d done, l later")}
      </p>
    </div>
  );
}
