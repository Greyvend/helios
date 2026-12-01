import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { useQuietThreadShell, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentShellStatus } from "~/state/shell";
import { buildThreadRouteParams, isThreadRouteSnapshotAuthoritative } from "~/threadRoutes";
import { INBOX_SCAN_TASK_TITLE } from "./InboxPage";
import {
  clockTime,
  heliosInboxLive,
  isLiveThread,
  isOrchestrator,
  isSystemThread,
  needsUser,
  pickOrchestrator,
  timeAgo,
} from "./state";

const TIER_DOT = ["bg-destructive", "bg-warning", "bg-info", "bg-muted-foreground/40"] as const;

/** `/` is Helios's home once an orchestrator exists; until then T3's own landing stays. */
export function HeliosHomeRedirect(props: { readonly fallback: ReactNode }) {
  const environmentId = usePrimaryEnvironmentId();
  // The cached shell shown on load can predate the orchestrator, so only the server's says "none".
  const authoritative = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(environmentId),
  );
  const orchestrator = pickOrchestrator(useQuietThreadShells());
  if (orchestrator !== null) {
    return (
      <Navigate
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams({
          environmentId: orchestrator.environmentId,
          threadId: orchestrator.id,
        })}
        replace
      />
    );
  }
  return authoritative ? props.fallback : null;
}

/** Gives the orchestrator thread the home layout; every other thread renders as T3 renders it. */
export function HeliosHomeFrame(props: {
  readonly threadRef: ScopedThreadRef | null;
  readonly children: ReactNode;
}) {
  const shell = useQuietThreadShell(props.threadRef);
  if (shell === null || !isOrchestrator(shell)) return props.children;
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{props.children}</div>
      <HomeRail />
    </div>
  );
}

function HomeRail() {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const threads = useQuietThreadShells();
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const tasks = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );

  const work = threads.filter(
    (thread) => isLiveThread(thread) && !isSystemThread(thread) && !isOrchestrator(thread),
  );
  const waiting = work.filter(needsUser);
  const working = work.filter(
    (thread) =>
      thread.runtime?.status === "running" ||
      thread.runtime?.status === "waiting" ||
      thread.runtime?.status === "starting",
  );
  const open = (inbox.data?.items ?? []).filter((item) => item.state === "open");
  const lastScan = inbox.data?.lastScan ?? null;
  const schedules = tasks.data?.tasks ?? [];
  const scan = schedules.find((task) => task.title === INBOX_SCAN_TASK_TITLE);

  const openThread = (thread: EnvironmentThreadShell) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({ environmentId: thread.environmentId, threadId: thread.id }),
    });

  return (
    <aside className="hidden w-80 shrink-0 flex-col gap-5 overflow-y-auto border-l px-4 pt-(--workspace-topbar-height) pb-4 scrollbar-gutter-both lg:flex">
      <RailSection
        title={gt("Needs you")}
        count={open.length + waiting.length}
        to="/inbox"
        linkLabel={gt("Inbox")}
      >
        {open.slice(0, 4).map((item) => (
          <a
            key={item.id}
            href={item.url ?? undefined}
            target="_blank"
            rel="noreferrer"
            className="flex items-start gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-accent/50"
          >
            <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", TIER_DOT[item.tier])} />
            <span className="line-clamp-2">{item.title}</span>
          </a>
        ))}
        {waiting.slice(0, 3).map((thread) => (
          <ThreadLine key={thread.id} thread={thread} onOpen={() => openThread(thread)} warn />
        ))}
        {open.length + waiting.length === 0 ? (
          <p className="px-1.5 text-muted-foreground text-sm">{gt("Nothing waits on you.")}</p>
        ) : null}
      </RailSection>

      <RailSection
        title={gt("In flight")}
        count={working.length}
        to="/chats"
        linkLabel={gt("Chats")}
      >
        {working.slice(0, 6).map((thread) => (
          <ThreadLine key={thread.id} thread={thread} onOpen={() => openThread(thread)} />
        ))}
        {working.length === 0 ? (
          <p className="px-1.5 text-muted-foreground text-sm">{gt("No thread is running.")}</p>
        ) : null}
      </RailSection>

      <RailSection
        title={gt("Schedules")}
        count={schedules.filter((task) => task.enabled).length}
        to="/schedules"
        linkLabel={gt("All")}
      >
        <p className="px-1.5 text-muted-foreground text-xs">
          {lastScan === null
            ? gt("Inbox never scanned")
            : gt("Inbox scanned {time}", { time: clockTime(lastScan.at) })}
          {scan?.enabled && scan.nextRunAt !== null
            ? ` · ${gt("next {when}", { when: timeAgo(scan.nextRunAt) })}`
            : ""}
        </p>
        {schedules
          .filter((task) => task.title !== INBOX_SCAN_TASK_TITLE)
          .map((task) => (
            <p key={task.id} className="flex items-center gap-2 px-1.5 text-xs">
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  task.enabled ? "bg-success" : "bg-muted-foreground/40",
                )}
              />
              <span className="truncate">{task.title}</span>
              <span className="ml-auto shrink-0 text-muted-foreground">
                {task.enabled ? gt("on") : gt("paused")}
              </span>
            </p>
          ))}
      </RailSection>
    </aside>
  );
}

function RailSection(props: {
  readonly title: string;
  readonly count: number;
  readonly to: "/inbox" | "/chats" | "/schedules";
  readonly linkLabel: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center gap-2 px-1.5">
        <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
          {props.title}
        </h2>
        <span className="text-muted-foreground text-xs tabular-nums">{props.count}</span>
        <Link
          to={props.to}
          className="ml-auto inline-flex items-center text-muted-foreground text-xs hover:text-foreground"
        >
          {props.linkLabel}
          <ChevronRightIcon className="size-3" />
        </Link>
      </div>
      {props.children}
    </section>
  );
}

function ThreadLine(props: {
  readonly thread: EnvironmentThreadShell;
  readonly onOpen: () => void;
  readonly warn?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={props.onOpen}
      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-accent/50"
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          props.warn ? "bg-warning" : "animate-pulse bg-info",
        )}
      />
      <span className="min-w-0 flex-1 truncate">{props.thread.title}</span>
      <span className="shrink-0 text-muted-foreground text-xs">
        {timeAgo(props.thread.updatedAt)}
      </span>
    </button>
  );
}
