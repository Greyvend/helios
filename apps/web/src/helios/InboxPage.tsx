import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { HeliosInboxItem, HeliosInboxSource, HeliosInboxState } from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
  XIcon,
} from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";

import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { cn } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import {
  clockTime,
  heliosInboxLive,
  heliosInboxUpdate,
  isLiveThread,
  isOrchestrator,
  isSystemThread,
  needsUser,
  timeAgo,
} from "./state";

/** The scheduled task the orchestrator creates to fill the inbox. */
export const INBOX_SCAN_TASK_TITLE = "Helios inbox scan";
const VIEW_KEY = "helios:inbox-view";

type Entry =
  | { readonly kind: "item"; readonly key: string; readonly item: HeliosInboxItem }
  | { readonly kind: "thread"; readonly key: string; readonly thread: EnvironmentThreadShell };

const SOURCE_LABEL: Record<HeliosInboxSource, string> = {
  slack: "Slack",
  linear: "Linear",
  gmail: "Gmail",
  github: "GitHub",
  other: "Other",
};

const TIER_DOT = ["bg-destructive", "bg-warning", "bg-info", "bg-muted-foreground/40"] as const;

function readView(): "list" | "cards" {
  try {
    return localStorage.getItem(VIEW_KEY) === "cards" ? "cards" : "list";
  } catch {
    return "list";
  }
}

function tomorrowMorning() {
  const at = new Date();
  at.setDate(at.getDate() + 1);
  at.setHours(9, 0, 0, 0);
  return at.toISOString();
}

export function InboxPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const tasks = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const update = useAtomCommand(heliosInboxUpdate, { label: "helios inbox update" });
  const runNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "helios inbox scan now",
  });
  const threads = useQuietThreadShells();
  const [view, setView] = useState(readView);
  const [cardIndex, setCardIndex] = useState(0);
  const [scanning, setScanning] = useState(false);

  const items = inbox.data?.items ?? [];
  const lastScan = inbox.data?.lastScan ?? null;
  const open = items.filter((item) => item.state === "open");
  const later = items.filter((item) => item.state === "later");
  const conversations = open.filter((item) => item.source !== "gmail");
  const email = open.filter((item) => item.source === "gmail");
  const waitingThreads = threads
    .filter(
      (thread) =>
        isLiveThread(thread) &&
        !isSystemThread(thread) &&
        !isOrchestrator(thread) &&
        needsUser(thread),
    )
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const scanTask = tasks.data?.tasks.find((task) => task.title === INBOX_SCAN_TASK_TITLE) ?? null;
  const failedSources = lastScan?.sources.filter((source) => !source.ok) ?? [];

  const entries: ReadonlyArray<Entry> = [
    ...conversations.map((item) => ({ kind: "item" as const, key: item.id, item })),
    ...email.map((item) => ({ kind: "item" as const, key: item.id, item })),
    ...waitingThreads.map((thread) => ({ kind: "thread" as const, key: thread.id, thread })),
  ];

  const changeView = (next: "list" | "cards") => {
    setView(next);
    setCardIndex(0);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Private windows refuse storage; the view still switches for this visit.
    }
  };

  const setState = (item: HeliosInboxItem, state: HeliosInboxState) => {
    if (environmentId === null) return;
    void update({
      environmentId,
      input: {
        ids: [item.id],
        state,
        ...(state === "later" ? { snoozedUntil: tomorrowMorning() } : {}),
      },
    });
  };

  const openThread = (thread: EnvironmentThreadShell) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({ environmentId: thread.environmentId, threadId: thread.id }),
    });

  const scanNow = async () => {
    if (environmentId === null || scanTask === null) return;
    setScanning(true);
    await runNow({ environmentId, input: { id: scanTask.id } });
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
        <div className="flex items-center gap-1.5">
          {lastScan?.sources.map((source) => (
            <span
              key={source.source}
              className="inline-flex items-center gap-1 text-muted-foreground text-xs"
            >
              <span
                className={cn("size-1.5 rounded-full", source.ok ? "bg-success" : "bg-destructive")}
              />
              {SOURCE_LABEL[source.source]}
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
                    source: SOURCE_LABEL[source.source],
                    error: source.error ?? gt("unknown error"),
                  }),
                )
                .join(" · ")}
            </Notice>
          )}

          {view === "cards" ? (
            <CardStack
              entries={entries}
              index={Math.min(cardIndex, Math.max(entries.length - 1, 0))}
              onIndex={setCardIndex}
              onState={setState}
              onOpenThread={openThread}
            />
          ) : (
            <>
              <Section title={gt("Slack and Linear")} count={conversations.length}>
                {conversations.map((item) => (
                  <ItemRow key={item.id} item={item} onState={setState} />
                ))}
              </Section>
              <Section title={gt("Email")} count={email.length}>
                {email.map((item) => (
                  <ItemRow key={item.id} item={item} onState={setState} />
                ))}
              </Section>
              <Section title={gt("Threads waiting on you")} count={waitingThreads.length}>
                {waitingThreads.map((thread) => (
                  <ThreadRow key={thread.id} thread={thread} onOpen={() => openThread(thread)} />
                ))}
              </Section>
              {later.length === 0 ? null : (
                <Section title={gt("Later")} count={later.length} muted>
                  {later.map((item) => (
                    <ItemRow key={item.id} item={item} onState={setState} />
                  ))}
                </Section>
              )}
              {entries.length === 0 ? (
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

function Notice({ children, tone }: { children: ReactNode; tone?: "error" }) {
  return (
    <div
      className={cn(
        "rounded-lg border px-3 py-2 text-sm",
        tone === "error"
          ? "border-destructive/32 bg-destructive/4 text-destructive-foreground"
          : "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      {children}
    </div>
  );
}

function Section(props: {
  readonly title: string;
  readonly count: number;
  readonly muted?: boolean;
  readonly children: ReactNode;
}) {
  if (props.count === 0) return null;
  return (
    <section className={cn("flex flex-col gap-1", props.muted && "opacity-70")}>
      <h2 className="flex items-center gap-2 px-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
        {props.title}
        <span className="tabular-nums">{props.count}</span>
      </h2>
      <div className="flex flex-col divide-y divide-border rounded-lg border">{props.children}</div>
    </section>
  );
}

function ItemActions(props: {
  readonly item: HeliosInboxItem;
  readonly onState: (item: HeliosInboxItem, state: HeliosInboxState) => void;
}) {
  const gt = useGT();
  const { item, onState } = props;
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {item.url === null ? null : (
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt("Open at the source")}
          render={<a href={item.url} target="_blank" rel="noreferrer" />}
        >
          <ExternalLinkIcon />
        </Button>
      )}
      {item.state === "later" ? null : (
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt("Later")}
          onClick={() => onState(item, "later")}
        >
          <ClockIcon />
        </Button>
      )}
      <Button
        size="icon-sm"
        variant="ghost-muted"
        aria-label={gt("Done")}
        onClick={() => onState(item, "done")}
      >
        <CheckIcon />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost-destructive"
        aria-label={gt("Dismiss")}
        onClick={() => onState(item, "dismissed")}
      >
        <XIcon />
      </Button>
    </div>
  );
}

function ItemRow(props: {
  readonly item: HeliosInboxItem;
  readonly onState: (item: HeliosInboxItem, state: HeliosInboxState) => void;
}) {
  const { item } = props;
  return (
    <div className="group flex items-start gap-3 px-3 py-2.5">
      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", TIER_DOT[item.tier])} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{item.title}</div>
        <div className="mt-0.5 flex items-center gap-1.5 text-muted-foreground text-xs">
          <span>{SOURCE_LABEL[item.source]}</span>
          {item.who === null ? null : <span className="truncate">· {item.who}</span>}
          <span>· {timeAgo(item.at)}</span>
        </div>
        {item.quote === null ? null : (
          <p className="mt-1 line-clamp-2 text-muted-foreground text-xs italic">{item.quote}</p>
        )}
      </div>
      <ItemActions item={item} onState={props.onState} />
    </div>
  );
}

function ThreadRow(props: {
  readonly thread: EnvironmentThreadShell;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const { thread } = props;
  const reason = thread.hasPendingApprovals
    ? gt("Needs approval")
    : thread.hasPendingUserInput
      ? gt("Asked you a question")
      : gt("Failed");
  return (
    <button
      type="button"
      onClick={props.onOpen}
      className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left hover:bg-accent/50"
    >
      <span
        className={cn(
          "size-2 shrink-0 rounded-full",
          thread.latestRun?.status === "failed" ? "bg-destructive" : "bg-warning",
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{thread.title}</div>
        <div className="mt-0.5 text-muted-foreground text-xs">
          {reason} · {timeAgo(thread.updatedAt)}
        </div>
      </div>
      <ChevronRightIcon className="size-4 text-muted-foreground" />
    </button>
  );
}

function CardStack(props: {
  readonly entries: ReadonlyArray<Entry>;
  readonly index: number;
  readonly onIndex: (index: number) => void;
  readonly onState: (item: HeliosInboxItem, state: HeliosInboxState) => void;
  readonly onOpenThread: (thread: EnvironmentThreadShell) => void;
}) {
  const gt = useGT();
  const entry = props.entries[props.index];
  if (entry === undefined) {
    return (
      <p className="py-16 text-center text-muted-foreground text-sm">
        {gt("Nothing waits on you.")}
      </p>
    );
  }
  const next = () => props.onIndex((props.index + 1) % props.entries.length);
  const act = (state: HeliosInboxState) => {
    if (entry.kind === "item") props.onState(entry.item, state);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "j" || event.key === "ArrowRight") next();
    else if (event.key === "k" || event.key === "ArrowLeft")
      props.onIndex((props.index - 1 + props.entries.length) % props.entries.length);
    else if (event.key === "d") act("done");
    else if (event.key === "l") act("later");
    else if (event.key === "Enter" && entry.kind === "thread") props.onOpenThread(entry.thread);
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
        {gt("{current} of {total}", { current: props.index + 1, total: props.entries.length })}
      </div>
      <div className="w-full rounded-xl border bg-card p-6 shadow-sm">
        {entry.kind === "item" ? (
          <>
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <span className={cn("size-2 rounded-full", TIER_DOT[entry.item.tier])} />
              {SOURCE_LABEL[entry.item.source]}
              {entry.item.who === null ? null : <span>· {entry.item.who}</span>}
              <span>· {timeAgo(entry.item.at)}</span>
            </div>
            <h2 className="mt-3 text-lg leading-snug">{entry.item.title}</h2>
            {entry.item.quote === null ? null : (
              <blockquote className="mt-3 border-l-2 pl-3 text-muted-foreground text-sm">
                {entry.item.quote}
              </blockquote>
            )}
          </>
        ) : (
          <>
            <div className="text-muted-foreground text-xs">{gt("Thread")}</div>
            <h2 className="mt-3 text-lg leading-snug">{entry.thread.title}</h2>
          </>
        )}
      </div>
      <div className="flex items-center gap-2">
        {entry.kind === "item" ? (
          <>
            {entry.item.url === null ? null : (
              <Button
                variant="outline"
                render={<a href={entry.item.url} target="_blank" rel="noreferrer" />}
              >
                <ExternalLinkIcon />
                {gt("Open")}
              </Button>
            )}
            <Button variant="outline" onClick={() => act("later")}>
              <ClockIcon />
              {gt("Later")}
            </Button>
            <Button onClick={() => act("done")}>
              <CheckIcon />
              {gt("Done")}
            </Button>
          </>
        ) : (
          <Button onClick={() => props.onOpenThread(entry.thread)}>{gt("Open thread")}</Button>
        )}
        <Button variant="ghost" onClick={next}>
          {gt("Skip")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">{gt("Keys: j/k move, d done, l later")}</p>
    </div>
  );
}
