import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type HeliosPriorities,
  type HeliosPriority,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ArchiveIcon,
  CheckCheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  CircleSlashIcon,
  Columns2Icon,
  ExternalLinkIcon,
  ListTreeIcon,
  MessageSquareReplyIcon,
  RotateCcwIcon,
  StarIcon,
  SunIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { resolveThreadStatusPill } from "~/components/Sidebar.logic";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { SidebarInset } from "~/components/ui/sidebar";
import { ThreadRenameInput } from "~/components/sidebar/SidebarThreadRow";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import { Toggle as ToggleButton } from "~/components/ui/toggle";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { readEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { useEnvironmentQuery } from "~/state/query";
import { buildThreadRouteParams } from "~/threadRoutes";
import {
  IconAction,
  Notice,
  ReplyBox,
  RiskBadge,
  ROW_LINK_CLASS,
  rowLinkProps,
  Section,
} from "./ListParts";
import {
  heliosInboxLive,
  isSettled,
  isWorking,
  localDay,
  needsUser,
  type ThreadTicket,
  threadGroup,
  threadTickets,
  threadRisk,
  timeAgo,
  workspaceThreads,
} from "./state";
import { families, type GraphRow, graphRows } from "./families";
import { openPane } from "./panes";
import { PullRequestBadge } from "./PullRequestBadge";
import { TicketLinks } from "./TicketLinks";
import { type ThreadAnswer, useInboxActions } from "./useInboxActions";

type GroupBy = "project" | "group" | "status";
const GROUP_BY_KEY = "helios:threads-group-by";
const TREE_KEY = "helios:threads-tree";
const CHECK_IN_PROMPT =
  "Check active threads across all projects and the Helios inbox. Summarize what needs attention today and use helios_priorities_set to record the priorities.";

function readGroupBy(): GroupBy {
  try {
    const value = localStorage.getItem(GROUP_BY_KEY);
    return value === "project" || value === "group" ? value : "status";
  } catch {
    return "status";
  }
}

function readTree(): boolean {
  try {
    return localStorage.getItem(TREE_KEY) === "1";
  } catch {
    return false;
  }
}

const refOf = (thread: EnvironmentThreadShell) => ({
  environmentId: thread.environmentId,
  threadId: thread.id,
});

const newestFirst = (a: EnvironmentThreadShell, b: EnvironmentThreadShell) =>
  b.updatedAt.localeCompare(a.updatedAt);

export function ThreadsPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const threads = useQuietThreadShells();
  const projects = useProjects();
  const threadActions = useThreadActions();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const actions = useInboxActions();
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState(readGroupBy);
  const [tree, setTree] = useState(readTree);
  // Folded whenever the view opens or its grouping changes; never remembered.
  const [settledOpen, setSettledOpen] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);

  const priorities = inbox.data?.priorities ?? null;
  const projectTitle = new Map(projects.map((project) => [project.id, project.title]));
  const firstMessageTickets = inbox.data?.threadTickets ?? {};
  const resumedAt = inbox.data?.resumedThreads ?? {};
  const startedBy = inbox.data?.threadParents ?? {};
  const parentOf = (thread: EnvironmentThreadShell) =>
    (thread.lineage.relationshipToParent === "fork" ? thread.lineage.parentThreadId : null) ??
    startedBy[thread.id] ??
    null;
  const ticketsOf = (thread: EnvironmentThreadShell) =>
    threadTickets(thread, firstMessageTickets[thread.id]);
  const work = workspaceThreads(threads, environmentId, inbox.data);
  const byId = new Map(work.map((thread) => [thread.id, thread]));
  const linkedPriorities =
    priorities === null
      ? null
      : {
          ...priorities,
          items: priorities.items.filter((item) => item.threadIds.some((id) => byId.has(id))),
        };
  const today = linkedPriorities?.date === localDay() ? linkedPriorities : null;
  // Today's priorities own their threads; the list below is the background track.
  const onPriorities = new Set(today?.items.flatMap((item) => item.threadIds) ?? []);
  const needle = query.trim().toLowerCase();
  const matches = (...fields: ReadonlyArray<string | null | undefined>) =>
    needle === "" || fields.some((field) => (field ?? "").toLowerCase().includes(needle));
  const visible = work.filter(
    (thread) =>
      !onPriorities.has(thread.id) &&
      // A settled thread that still asks for something stays in Waiting on you, as the badge counts it.
      (!isSettled(thread) || needsUser(thread)) &&
      matches(
        thread.title,
        thread.branch,
        threadGroup(thread),
        projectTitle.get(thread.projectId),
        ...ticketsOf(thread).map((ticket) => ticket.id),
      ),
  );
  const waitingThreads = visible.filter(needsUser).toSorted(newestFirst);
  const settled = work
    .filter(
      (thread) =>
        isSettled(thread) &&
        !needsUser(thread) &&
        !onPriorities.has(thread.id) &&
        matches(
          thread.title,
          thread.branch,
          threadGroup(thread),
          projectTitle.get(thread.projectId),
        ),
    )
    .toSorted(newestFirst);
  const starred = visible
    .filter((thread) => thread.pinnedAt !== null && !needsUser(thread))
    .toSorted(newestFirst);
  const rest = visible
    .filter((thread) => thread.pinnedAt === null && !needsUser(thread))
    .toSorted(newestFirst);

  const tied = tree ? families([...starred, ...waitingThreads, ...rest], parentOf) : null;
  const top = (list: ReadonlyArray<EnvironmentThreadShell>) =>
    tied === null ? list : list.filter((thread) => !tied.nested.has(thread.id));
  const topStarred = top(starred);
  const topWaiting = top(waitingThreads);

  const statusOrder = [gt`Working`, gt`Idle`] as const;
  const statusGroup = (thread: EnvironmentThreadShell) =>
    isWorking(thread) ? statusOrder[0] : statusOrder[1];
  const statusRank = (title: string) => (statusOrder as ReadonlyArray<string>).indexOf(title);
  const keyOf = (thread: EnvironmentThreadShell) =>
    groupBy === "project"
      ? (projectTitle.get(thread.projectId) ?? gt`No project`)
      : groupBy === "group"
        ? (threadGroup(thread) ?? gt`Ungrouped`)
        : statusGroup(thread);
  const groups = new Map<string, EnvironmentThreadShell[]>(
    groupBy === "status" && needle !== "" ? statusOrder.map((title) => [title, []]) : [],
  );
  for (const thread of top(rest)) {
    const key = keyOf(thread);
    groups.set(key, [...(groups.get(key) ?? []), thread]);
  }
  const orderedGroups = [...groups.entries()].toSorted(([a, x], [b, y]) =>
    groupBy === "status" ? statusRank(a) - statusRank(b) : y.length - x.length,
  );

  const changeTree = (next: boolean) => {
    setTree(next);
    try {
      localStorage.setItem(TREE_KEY, next ? "1" : "0");
    } catch {
      // Storage can be off in private windows; the view still changes now.
    }
  };

  const changeGroupBy = (next: GroupBy) => {
    setGroupBy(next);
    setSettledOpen(false);
    try {
      localStorage.setItem(GROUP_BY_KEY, next);
    } catch {
      // Storage can be off in private windows; the grouping still applies now.
    }
  };

  const open = (thread: EnvironmentThreadShell, beside = false) =>
    beside
      ? openPane(refOf(thread))
      : void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(refOf(thread)),
        });

  const answer = async (thread: EnvironmentThreadShell, reply: ThreadAnswer) => {
    const done = await actions.answerThread(thread, reply);
    if (done === "open") open(thread);
    return done === true;
  };

  /** Serge's own words for today, if any, go with the request; the inbox and threads do the rest. */
  const checkIn = async (focus: string) => {
    const orchestrator = actions.orchestrator;
    if (orchestrator === null) {
      void navigate({ to: "/orchestrator" });
      return false;
    }
    setCheckingIn(true);
    const text = focus === "" ? CHECK_IN_PROMPT : `${CHECK_IN_PROMPT}\nSerge's focus: "${focus}"`;
    const sent = await actions.sendTo(orchestrator, text);
    setCheckingIn(false);
    if (sent._tag === "Success") open(orchestrator);
    return sent._tag === "Success";
  };

  // The same checks as renaming from the thread's header: no empty title, no-op when unchanged.
  const rename = (thread: EnvironmentThreadShell, title: string) => {
    const trimmed = title.trim();
    if (trimmed.length === 0) {
      toastManager.add({ type: "warning", title: gt`Thread title cannot be empty` });
      return;
    }
    if (trimmed === thread.title) return;
    void updateThreadMetadata({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, title: trimmed },
    }).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: gt`Failed to rename thread`,
          description: error instanceof Error ? error.message : gt`An error occurred.`,
        });
      }
    });
  };

  const row = (
    thread: EnvironmentThreadShell,
    graph?: { readonly row: GraphRow<EnvironmentThreadShell>; readonly deepest: number },
  ) => (
    <ThreadRow
      key={`${thread.environmentId}:${thread.id}`}
      thread={thread}
      graph={graph}
      project={projectTitle.get(thread.projectId) ?? null}
      tickets={ticketsOf(thread)}
      resumedAt={resumedAt[thread.id] ?? null}
      onOpen={(beside) => open(thread, beside)}
      onRename={
        readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope)
          ? (title) => rename(thread, title)
          : undefined
      }
      onAnswer={(reply) => answer(thread, reply)}
      onStar={() =>
        void (thread.pinnedAt === null
          ? threadActions.pinThread(refOf(thread))
          : threadActions.unpinThread(refOf(thread)))
      }
      onSettle={() => void threadActions.settleThread(refOf(thread))}
      onUnsettle={() => void threadActions.unsettleThread(refOf(thread))}
      onArchive={() => void threadActions.archiveThread(refOf(thread))}
    />
  );

  /** Plain rows, or in Tree the top threads with their children drawn as a graph. */
  const list = (threads: ReadonlyArray<EnvironmentThreadShell>): ReactNode => {
    if (tied === null) return threads.map((thread) => row(thread));
    const rows = graphRows(threads, tied.childrenOf);
    // Titles line up across the section, right of its deepest lane.
    const deepest = Math.max(0, ...rows.map((item) => item.depth));
    return rows.map((graph) => row(graph.thread, { row: graph, deepest }));
  };
  return (
    <SidebarInset {...workspaceAreaProps("threads", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">{gt`Threads`}</h1>
        <span className="text-muted-foreground text-xs tabular-nums">{work.length}</span>
        <div className="ml-2 w-64 max-w-[40vw]">
          <Input
            size="sm"
            value={query}
            placeholder={gt`Search threads`}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <SharedTooltipTrigger
            label={gt`Tree: show the threads a thread started under it`}
            side="bottom"
            render={
              <ToggleButton
                aria-label={gt`Tree`}
                variant="segmented"
                size="sm"
                pressed={tree}
                onPressedChange={changeTree}
              />
            }
          >
            <ListTreeIcon />
            {gt`Tree`}
          </SharedTooltipTrigger>
          <ToggleGroup
            aria-label={gt`Group threads by`}
            variant="segmented"
            value={[groupBy]}
            onValueChange={(next) => {
              const value = next[0];
              if (value === "project" || value === "group" || value === "status")
                changeGroupBy(value);
            }}
          >
            <Toggle value="status">{gt`Status`}</Toggle>
            <Toggle value="project">{gt`Project`}</Toggle>
            <Toggle value="group">{gt({ context: "custom thread group" })`Group`}</Toggle>
          </ToggleGroup>
        </div>
      </WorkspacePageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-5">
          {actions.notice === null ? null : <Notice tone="error">{actions.notice}</Notice>}
          <TodayPanel
            today={today}
            last={linkedPriorities}
            threads={byId}
            busy={checkingIn}
            onCheckIn={checkIn}
            row={row}
          />
          <Section plain title={gt`Starred`} count={topStarred.length}>
            {list(topStarred)}
          </Section>
          <Section
            plain
            title={gt`Waiting on you`}
            count={topWaiting.length}
            {...(needle === "" ? {} : { empty: gt`No matches.` })}
          >
            {list(topWaiting)}
          </Section>
          {orderedGroups.map(([title, members]) => (
            <Section
              plain
              key={title}
              title={title}
              count={members.length}
              {...(needle === "" ? {} : { empty: gt`No matches.` })}
            >
              {list(members)}
            </Section>
          ))}
          <SettledSection
            count={settled.length}
            open={settledOpen}
            onToggle={() => setSettledOpen((value) => !value)}
          >
            {settled.map((thread) => row(thread))}
          </SettledSection>
          {needle === "" && visible.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground text-sm">
              {gt`No background threads.`}
            </p>
          ) : null}
        </div>
      </div>
    </SidebarInset>
  );
}

const PRIORITY_ICON = {
  todo: <CircleIcon className="size-4 text-muted-foreground" />,
  doing: <CircleDotIcon className="size-4 text-info-foreground" />,
  done: <CircleCheckIcon className="size-4 text-success-foreground" />,
  dropped: <CircleSlashIcon className="size-4 text-muted-foreground" />,
} as const;

/** Today's priorities from the daily check-in, each with the threads moving it. */
function TodayPanel(props: {
  readonly today: HeliosPriorities | null;
  readonly last: HeliosPriorities | null;
  readonly threads: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly busy: boolean;
  readonly onCheckIn: (focus: string) => Promise<boolean>;
  readonly row: (thread: EnvironmentThreadShell) => React.ReactNode;
}) {
  const gt = useGT();
  const [asking, setAsking] = useState(false);
  const items = props.today?.items ?? [];
  const done = items.filter((item) => item.status === "done").length;
  const counted = items.filter((item) => item.status !== "dropped").length;
  const lastDone = props.last?.items.filter((item) => item.status === "done").length ?? 0;
  return (
    <section className="flex flex-col gap-1">
      <h2 className="flex items-center gap-2 px-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
        {gt`Today`}
        {props.today === null ? null : (
          <span className="tabular-nums">{gt`${{ done }} of ${{ total: counted }} done`}</span>
        )}
        <Button
          size="xs"
          variant={props.today === null ? "default" : "ghost-muted"}
          className="ml-auto"
          disabled={props.busy}
          onClick={() => setAsking((value) => !value)}
        >
          <SunIcon />
          {gt`Check in`}
        </Button>
      </h2>
      {asking ? (
        <div className="rounded-lg border px-3 pt-1 pb-3">
          <ReplyBox
            allowEmpty
            placeholder={gt`What must happen today? Optional: Enter sends`}
            onSend={props.onCheckIn}
            onClose={() => setAsking(false)}
          />
        </div>
      ) : null}
      {props.today === null ? (
        <div className="rounded-lg border border-dashed px-4 py-3 text-muted-foreground text-sm">
          {props.last === null
            ? gt`No priorities yet. Check in with the orchestrator: it gathers what changed and proposes today's list.`
            : gt`No check-in yet today. Last one ${{ date: props.last.date }}: ${{ done: lastDone }} of ${{ total: props.last.items.length }} done.`}
        </div>
      ) : (
        <div className="flex flex-col gap-1 rounded-xl bg-muted/30 p-1">
          {items.map((item, index) => (
            <PriorityBlock
              // oxlint-disable-next-line react/no-array-index-key -- priorities have no id; order is the list's identity
              key={index}
              rank={index + 1}
              item={item}
              threads={props.threads}
              row={props.row}
            />
          ))}
          {items.length === 0 ? (
            <p className="px-4 py-3 text-muted-foreground text-sm">{gt`Nothing set for today.`}</p>
          ) : null}
        </div>
      )}
    </section>
  );
}

function PriorityBlock(props: {
  readonly rank: number;
  readonly item: HeliosPriority;
  readonly threads: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly row: (thread: EnvironmentThreadShell) => React.ReactNode;
}) {
  const { item } = props;
  const linked = item.threadIds.flatMap((id) => {
    const thread = props.threads.get(id);
    return thread === undefined ? [] : [thread];
  });
  const closed = item.status === "done" || item.status === "dropped";
  return (
    <div className={cn("flex flex-col", closed && "opacity-60")}>
      <div className="flex items-start gap-3 px-3 py-2.5">
        <span className="mt-0.5 shrink-0">{PRIORITY_ICON[item.status]}</span>
        <div className="min-w-0 flex-1">
          <div className={cn("text-sm", item.status === "dropped" && "line-through")}>
            <span className="mr-1.5 text-muted-foreground tabular-nums">{props.rank}.</span>
            {item.title}
          </div>
          {item.why === null ? null : (
            <div className="mt-0.5 text-muted-foreground text-xs">{item.why}</div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {item.links.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-muted-foreground text-xs hover:text-foreground"
            >
              {link.label}
              <ExternalLinkIcon className="size-3" />
            </a>
          ))}
        </div>
      </div>
      {linked.length === 0 ? null : (
        <div className="ml-6 flex flex-col gap-px">{linked.map((thread) => props.row(thread))}</div>
      )}
    </div>
  );
}

function ThreadRow(props: {
  readonly thread: EnvironmentThreadShell;
  readonly project: string | null;
  readonly tickets: ReadonlyArray<ThreadTicket>;
  /** Set while the thread's latest turn is the one Helios resumed after a restart. */
  readonly resumedAt: string | null;
  /** Set in Tree: the row's place in the graph, drawn in place of its status dot. */
  readonly graph?:
    | { readonly row: GraphRow<EnvironmentThreadShell>; readonly deepest: number }
    | undefined;
  readonly onOpen: (beside: boolean) => void;
  readonly onRename: ((title: string) => void) | undefined;
  readonly onAnswer: (answer: ThreadAnswer) => Promise<boolean>;
  readonly onStar: () => void;
  readonly onSettle: () => void;
  readonly onUnsettle: () => void;
  readonly onArchive: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [replying, setReplying] = useState(false);
  const [draftTitle, setDraftTitle] = useState<string | null>(null);
  const { thread, onRename } = props;
  const risk = needsUser(thread) ? threadRisk(thread) : null;
  const pill = resolveThreadStatusPill({ thread });
  const starred = thread.pinnedAt !== null;
  const pr = thread.linkedPullRequest ?? thread.branchPullRequest ?? null;
  const group = threadGroup(thread);
  const latest = thread.source.latestVisibleMessage;
  return (
    <div
      {...(draftTitle === null
        ? rowLinkProps(
            thread.title,
            props.onOpen,
            onRename === undefined ? undefined : () => setDraftTitle(thread.title),
          )
        : {})}
      className={cn(
        "group/row relative flex items-start gap-3 rounded-lg py-2 pr-2 pl-3",
        ROW_LINK_CLASS,
        "bg-transparent",
      )}
      style={
        props.graph === undefined ? undefined : { paddingLeft: laneX(props.graph.deepest) + 16 }
      }
    >
      {props.graph === undefined ? (
        <span
          className={cn(
            "mt-1.5 size-2 shrink-0 rounded-full",
            pill?.dotClass ?? "bg-muted-foreground/30",
          )}
        />
      ) : (
        <GraphLane graph={props.graph.row} dotClass={pill?.dotClass ?? "bg-muted-foreground/40"} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          {onRename === undefined || draftTitle === null ? (
            <span className="min-w-0 truncate text-sm">{thread.title}</span>
          ) : (
            // The field hugs the title rather than filling the row.
            <span className="flex min-w-0 max-w-full [&>input]:field-sizing-content [&>input]:min-w-16 [&>input]:flex-none [&>input]:max-w-full">
              <ThreadRenameInput
                title={draftTitle}
                onTitleChange={setDraftTitle}
                onCommit={() => {
                  setDraftTitle(null);
                  onRename(draftTitle);
                }}
                onCancel={() => setDraftTitle(null)}
              />
            </span>
          )}
          {risk === null ? null : <RiskBadge risk={risk} />}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
          {pill === null ? null : <span className={pill.colorClass}>{m(pill.label)}</span>}
          {props.resumedAt === null ? null : (
            <SharedTooltipTrigger
              label={gt`Helios resumed this thread after a restart, ${{ time: timeAgo(props.resumedAt) }}`}
              render={<span className="shrink-0 cursor-default rounded bg-muted px-1" />}
            >
              {gt`Resumed`}
            </SharedTooltipTrigger>
          )}
          <span className="truncate">
            {[props.project, group, timeAgo(thread.updatedAt)].filter(Boolean).join(" · ")}
          </span>
          {pr === null ? null : (
            <PullRequestBadge environmentId={thread.environmentId} pullRequest={pr} />
          )}
          <TicketLinks tickets={props.tickets} />
        </div>
        {latest === null || latest.text.trim() === "" ? null : (
          <p className="mt-1 line-clamp-2 text-muted-foreground text-xs">{latest.text}</p>
        )}
        {replying ? (
          <div data-row-control className="cursor-auto">
            <ReplyBox
              onSend={(text) => props.onAnswer({ text })}
              onClose={() => setReplying(false)}
            />
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <IconAction
          label={gt`Reply`}
          tooltip={gt`Reply: send this thread a message`}
          onClick={() => setReplying((value) => !value)}
        >
          <MessageSquareReplyIcon />
        </IconAction>
        <IconAction
          label={starred ? gt`Unstar` : gt`Star`}
          tooltip={starred ? gt`Unstar` : gt`Star: keep it under Starred`}
          onClick={props.onStar}
        >
          <StarIcon className={cn(starred && "fill-warning text-warning-foreground")} />
        </IconAction>
        <div className="flex gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
          <IconAction
            label={gt`Open beside`}
            tooltip={gt`Open beside: in a pane next to the current view (Cmd-click a row)`}
            onClick={() => props.onOpen(true)}
          >
            <Columns2Icon />
          </IconAction>
          {isSettled(thread) ? (
            <IconAction
              label={gt`Unsettle`}
              tooltip={gt`Unsettle: back with the active threads`}
              onClick={props.onUnsettle}
            >
              <RotateCcwIcon />
            </IconAction>
          ) : (
            <IconAction
              label={gt`Settle`}
              tooltip={gt`Settle: not now; it folds into Settled`}
              onClick={props.onSettle}
            >
              <CheckCheckIcon />
            </IconAction>
          )}
          <IconAction
            label={gt`Archive`}
            tooltip={gt`Archive: put it away for good`}
            destructive
            onClick={props.onArchive}
          >
            <ArchiveIcon />
          </IconAction>
        </div>
      </div>
    </div>
  );
}

// Each family's line colour; a lone thread draws only its node.
const LANE_COLORS = [
  { line: "bg-sky-500/55", stroke: "stroke-sky-500/55" },
  { line: "bg-violet-500/55", stroke: "stroke-violet-500/55" },
  { line: "bg-amber-500/55", stroke: "stroke-amber-500/55" },
  { line: "bg-emerald-500/55", stroke: "stroke-emerald-500/55" },
  { line: "bg-pink-500/55", stroke: "stroke-pink-500/55" },
] as const;
const LANE_STEP = 16;
// The title line's middle: the row's 8px padding plus half its 20px line.
const NODE_Y = 18;
const laneX = (depth: number) => 16 + depth * LANE_STEP;

/** A row's slice of the Tree graph, like a git history: the node, its curve in and lines through. */
function GraphLane(props: {
  readonly graph: GraphRow<EnvironmentThreadShell>;
  readonly dotClass: string;
}) {
  const { depth, from, through, down, family } = props.graph;
  const color = LANE_COLORS[Math.max(family, 0) % LANE_COLORS.length]!;
  const x = laneX(depth);
  // Rows sit 1px apart; the lines reach across the gap so they read as one.
  const line = "absolute -bottom-px w-0.5 -translate-x-1/2 rounded-full";
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-y-0 left-0"
      style={{ width: x + 8 }}
    >
      {through.map((level) => (
        <span
          key={level}
          className={cn(line, "top-0", color.line)}
          style={{ left: laneX(level) }}
        />
      ))}
      {down ? <span className={cn(line, color.line)} style={{ left: x, top: NODE_Y }} /> : null}
      {from === null ? null : (
        <svg className="absolute top-0 left-0 overflow-visible" width={x + 8} height={NODE_Y}>
          <path
            d={`M${laneX(from)} 0 C${laneX(from)} ${NODE_Y * 0.7}, ${x} ${NODE_Y * 0.35}, ${x} ${NODE_Y}`}
            className={color.stroke}
            strokeWidth={2}
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      )}
      <span
        className={cn(
          "absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
          props.dotClass,
        )}
        style={{ left: x, top: NODE_Y }}
      />
    </span>
  );
}

/** Settled threads under the rest, folded behind a chevron; their rows stay dimmed when open. */
function SettledSection(props: {
  readonly count: number;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  if (props.count === 0) return null;
  const Chevron = props.open ? ChevronDownIcon : ChevronRightIcon;
  return (
    <section className="flex flex-col gap-1">
      <h2 className="flex items-center px-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
        <button
          type="button"
          aria-expanded={props.open}
          onClick={props.onToggle}
          className="flex cursor-pointer items-center gap-2 rounded uppercase tracking-wide outline-none hover:text-foreground focus-visible:text-foreground"
        >
          {gt`Settled`}
          <span className="tabular-nums">{props.count}</span>
          <Chevron className="-ms-1 size-3.5" />
        </button>
      </h2>
      {props.open ? <div className="flex flex-col gap-px opacity-60">{props.children}</div> : null}
    </section>
  );
}
