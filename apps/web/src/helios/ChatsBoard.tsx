import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ArchiveIcon, CheckCheckIcon, StarIcon } from "lucide-react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { useState } from "react";

import { resolveThreadStatusPill } from "~/components/Sidebar.logic";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { SidebarInset } from "~/components/ui/sidebar";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";
import {
  isLiveThread,
  isOrchestrator,
  isSystemThread,
  needsUser,
  threadGroup,
  timeAgo,
} from "./state";

type GroupBy = "project" | "group" | "status";
const GROUP_BY_KEY = "helios:chats-group-by";

function readGroupBy(): GroupBy {
  try {
    const value = localStorage.getItem(GROUP_BY_KEY);
    return value === "group" || value === "status" ? value : "project";
  } catch {
    return "project";
  }
}

const refOf = (thread: EnvironmentThreadShell) => ({
  environmentId: thread.environmentId,
  threadId: thread.id,
});

const isSettled = (thread: EnvironmentThreadShell) =>
  thread.settledOverride === "settled" ||
  (thread.settledAt !== null && thread.settledOverride !== "active");

export function ChatsBoard() {
  const gt = useGT();
  const navigate = useNavigate();
  const threads = useQuietThreadShells();
  const projects = useProjects();
  const actions = useThreadActions();
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState(readGroupBy);
  const [showSettled, setShowSettled] = useState(false);

  const projectTitle = new Map(projects.map((project) => [project.id, project.title]));
  const needle = query.trim().toLowerCase();
  const visible = threads.filter(
    (thread) =>
      isLiveThread(thread) &&
      !isSystemThread(thread) &&
      !isOrchestrator(thread) &&
      (showSettled || !isSettled(thread)) &&
      (needle === "" ||
        thread.title.toLowerCase().includes(needle) ||
        (thread.branch ?? "").toLowerCase().includes(needle) ||
        (projectTitle.get(thread.projectId) ?? "").toLowerCase().includes(needle)),
  );
  const byRecency = (a: EnvironmentThreadShell, b: EnvironmentThreadShell) =>
    b.updatedAt.localeCompare(a.updatedAt);
  const starred = visible.filter((thread) => thread.pinnedAt !== null).toSorted(byRecency);
  const rest = visible.filter((thread) => thread.pinnedAt === null).toSorted(byRecency);

  const statusGroup = (thread: EnvironmentThreadShell) =>
    needsUser(thread)
      ? gt("Needs you")
      : thread.runtime?.status === "running" || thread.runtime?.status === "waiting"
        ? gt("Working")
        : isSettled(thread)
          ? gt("Settled")
          : gt("Idle");
  const keyOf = (thread: EnvironmentThreadShell) =>
    groupBy === "project"
      ? (projectTitle.get(thread.projectId) ?? gt("No project"))
      : groupBy === "group"
        ? (threadGroup(thread) ?? gt("Ungrouped"))
        : statusGroup(thread);
  const groups = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of rest) {
    const key = keyOf(thread);
    groups.set(key, [...(groups.get(key) ?? []), thread]);
  }

  const changeGroupBy = (next: GroupBy) => {
    setGroupBy(next);
    try {
      localStorage.setItem(GROUP_BY_KEY, next);
    } catch {
      // Storage can be off in private windows; the grouping still applies now.
    }
  };

  const open = (thread: EnvironmentThreadShell) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(refOf(thread)),
    });

  const card = (thread: EnvironmentThreadShell) => (
    <ThreadCard
      key={`${thread.environmentId}:${thread.id}`}
      thread={thread}
      project={projectTitle.get(thread.projectId) ?? null}
      onOpen={() => open(thread)}
      onStar={() =>
        void (thread.pinnedAt === null
          ? actions.pinThread(refOf(thread))
          : actions.unpinThread(refOf(thread)))
      }
      onSettle={() => void actions.settleThread(refOf(thread))}
      onArchive={() => void actions.archiveThread(refOf(thread))}
    />
  );

  return (
    <SidebarInset {...workspaceAreaProps("chats", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">{gt("Chats")}</h1>
        <span className="text-muted-foreground text-xs tabular-nums">{visible.length}</span>
        <div className="ml-2 w-64 max-w-[40vw]">
          <Input
            size="sm"
            value={query}
            placeholder={gt("Search chats")}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button
            size="sm"
            variant={showSettled ? "outline" : "ghost-muted"}
            onClick={() => setShowSettled((value) => !value)}
          >
            {gt("Show settled")}
          </Button>
          <ToggleGroup
            aria-label={gt("Group chats by")}
            variant="segmented"
            value={[groupBy]}
            onValueChange={(next) => {
              const value = next[0];
              if (value === "project" || value === "group" || value === "status")
                changeGroupBy(value);
            }}
          >
            <Toggle value="project">{gt("Project")}</Toggle>
            <Toggle value="group">{gt("Group", { $context: "custom thread group" })}</Toggle>
            <Toggle value="status">{gt("Status")}</Toggle>
          </ToggleGroup>
        </div>
      </WorkspacePageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-6 px-4 py-5">
          {starred.length === 0 ? null : (
            <BoardSection title={gt("Starred")} count={starred.length} accent>
              {starred.map(card)}
            </BoardSection>
          )}
          {[...groups.entries()]
            .toSorted(([, a], [, b]) => b.length - a.length)
            .map(([title, members]) => (
              <BoardSection key={title} title={title} count={members.length}>
                {members.map(card)}
              </BoardSection>
            ))}
          {visible.length === 0 ? (
            <p className="py-16 text-center text-muted-foreground text-sm">
              {gt("No chats match.")}
            </p>
          ) : null}
        </div>
      </div>
    </SidebarInset>
  );
}

function BoardSection(props: {
  readonly title: string;
  readonly count: number;
  readonly accent?: boolean;
  readonly children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2
        className={cn(
          "flex items-center gap-2 font-medium text-xs uppercase tracking-wide",
          props.accent ? "text-warning-foreground" : "text-muted-foreground",
        )}
      >
        {props.title}
        <span className="tabular-nums opacity-70">{props.count}</span>
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2">
        {props.children}
      </div>
    </section>
  );
}

function ThreadCard(props: {
  readonly thread: EnvironmentThreadShell;
  readonly project: string | null;
  readonly onOpen: () => void;
  readonly onStar: () => void;
  readonly onSettle: () => void;
  readonly onArchive: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { thread } = props;
  const pill = resolveThreadStatusPill({ thread });
  const starred = thread.pinnedAt !== null;
  const pr = thread.linkedPullRequest ?? thread.branchPullRequest ?? null;
  return (
    <div className="group relative flex flex-col gap-1.5 rounded-lg border bg-card p-3 hover:border-foreground/20">
      <button
        type="button"
        onClick={props.onOpen}
        className="absolute inset-0 cursor-pointer rounded-lg"
        aria-label={gt("Open {title}", { title: thread.title })}
      />
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "size-2 shrink-0 rounded-full",
            pill?.dotClass ?? "bg-muted-foreground/30",
            pill?.pulse && "animate-pulse",
          )}
        />
        <span className="min-w-0 flex-1 truncate font-medium text-sm">{thread.title}</span>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          className="relative z-10"
          aria-label={starred ? gt("Unstar") : gt("Star")}
          onClick={props.onStar}
        >
          <StarIcon className={cn(starred && "fill-warning text-warning-foreground")} />
        </Button>
      </div>
      <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
        {pill === null ? null : <span className={pill.colorClass}>{m(pill.label)}</span>}
        {props.project === null ? null : (
          <span className="truncate">{pill === null ? props.project : `· ${props.project}`}</span>
        )}
        <span className="ml-auto shrink-0">{timeAgo(thread.updatedAt)}</span>
      </div>
      <div className="flex items-center gap-1">
        {pr === null ? null : (
          <span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
            <PullRequestGlyph.pullRequest className="size-3" />#{pr.number}
          </span>
        )}
        <div className="relative z-10 ml-auto flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt("Settle")}
            onClick={props.onSettle}
          >
            <CheckCheckIcon />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-destructive"
            aria-label={gt("Archive")}
            onClick={props.onArchive}
          >
            <ArchiveIcon />
          </Button>
        </div>
      </div>
    </div>
  );
}
