import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  AuthOrchestrationOperateScope,
  type HeliosPriorities,
  type HeliosPriority,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArchiveIcon,
  CheckCheckIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  Columns2Icon,
  ExternalLinkIcon,
  ListTreeIcon,
  MessageSquareReplyIcon,
  RotateCcwIcon,
  Rows3Icon,
  SearchIcon,
  SlidersHorizontalIcon,
  StarIcon,
  SunIcon,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SidebarInset } from "~/components/ui/sidebar";
import { ThreadRenameInput } from "~/components/sidebar/SidebarThreadRow";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { readEnvironmentScope } from "~/state/session";
import { useEnvironmentQuery } from "~/state/query";
import { buildThreadRouteParams } from "~/threadRoutes";
import {
  IconAction,
  Notice,
  ReplyBox,
  ROW_LINK_CLASS,
  rowLinkProps,
  Section,
  SECTION_BAND_CLASS,
  RENAME_FIELD_CLASS,
} from "./ListParts";
import {
  heliosInboxLive,
  isSettled,
  isWorking,
  localDay,
  needsUser,
  type ThreadTicket,
  isProjectHome,
  pickProjectHome,
  threadTickets,
  topicTicket,
  shortAge,
  threadRisk,
  timeAgo,
  workspaceThreads,
} from "./state";
import { ThreadLeadIcon } from "./PriorityIcon";
import { RiskIcon, StatusGlyph } from "./StatusIcon";
import { families, type GraphRow, graphRows } from "./families";
import { openPane } from "./panes";
import { ProjectHeading } from "./ProjectHeading";
import { PullRequestBadge } from "./PullRequestBadge";
import { TicketLink } from "./TicketLinks";
import { useRenameThread } from "./useRenameThread";
import { type ThreadAnswer, useInboxActions } from "./useInboxActions";

type GroupBy = "project" | "status";
const GROUP_BY_KEY = "helios:threads-group-by";
const TREE_KEY = "helios:threads-tree";
const FOLDED_KEY = "helios:threads-folded";
const CHECK_IN_PROMPT =
  "Check active threads across all projects and the Helios inbox. Summarize what needs attention today and use helios_priorities_set to record the priorities.";

function readGroupBy(): GroupBy {
  try {
    const value = localStorage.getItem(GROUP_BY_KEY);
    // "group" was the custom grouping that projects replaced.
    return value === "project" || value === "group" ? "project" : "status";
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

/** The folded groups, as `${groupBy}:${key}`, saved on this device. */
function readFolded(): ReadonlySet<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]");
    return new Set(
      Array.isArray(value) ? value.filter((key): key is string => typeof key === "string") : [],
    );
  } catch {
    return new Set();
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
    environmentId === null
      ? null
      : heliosInboxLive({ environmentId, input: { includeThreadPreviews: true } }),
  );
  const threads = useQuietThreadShells();
  const projects = useProjects();
  const threadActions = useThreadActions();
  const rename = useRenameThread();
  const actions = useInboxActions();
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState(readGroupBy);
  const [tree, setTree] = useState(readTree);
  const [folded, setFolded] = useState(readFolded);
  const filterRef = useRef<HTMLInputElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- "/" focuses the filter from anywhere on the page, as in Linear
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select") !== null)
      ) {
        return;
      }
      event.preventDefault();
      filterRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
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
        matches(thread.title, thread.branch, projectTitle.get(thread.projectId)),
    )
    .toSorted(newestFirst);
  const starred = visible
    .filter((thread) => thread.pinnedAt !== null && !needsUser(thread))
    .toSorted(newestFirst);
  // By project, a project's main chat is its heading, not a row.
  const rest = visible
    .filter(
      (thread) =>
        thread.pinnedAt === null &&
        !needsUser(thread) &&
        !(groupBy === "project" && isProjectHome(thread)),
    )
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
  const keyOf = (thread: EnvironmentThreadShell): string =>
    groupBy === "project" ? thread.projectId : statusGroup(thread);
  const groups = new Map<string, EnvironmentThreadShell[]>(
    groupBy === "status" && needle !== "" ? statusOrder.map((title) => [title, []]) : [],
  );
  for (const thread of top(rest)) {
    const key = keyOf(thread);
    groups.set(key, [...(groups.get(key) ?? []), thread]);
  }
  // A project whose only chat is its main chat still shows its heading.
  if (groupBy === "project") {
    for (const thread of visible) {
      if (isProjectHome(thread) && !groups.has(thread.projectId)) groups.set(thread.projectId, []);
    }
  }
  const orderedGroups = [...groups.entries()].toSorted(([a, x], [b, y]) =>
    groupBy === "status" ? statusRank(a) - statusRank(b) : y.length - x.length,
  );

  const projectsById = new Map<string, (typeof projects)[number]>(
    projects.map((project) => [project.id, project]),
  );
  const heading = (key: string): ReactNode => {
    if (groupBy === "status") return key;
    const project = projectsById.get(key);
    return project === undefined ? (
      gt`No project`
    ) : (
      <ProjectHeading project={project} home={pickProjectHome(work, project.id)} />
    );
  };

  const changeTree = (next: boolean) => {
    setTree(next);
    try {
      localStorage.setItem(TREE_KEY, next ? "1" : "0");
    } catch {
      // Storage can be off in private windows; the view still changes now.
    }
  };

  const foldKey = (key: string) => `${groupBy}:${key}`;
  const allFolded =
    orderedGroups.length > 0 && orderedGroups.every(([key]) => folded.has(foldKey(key)));
  const changeFolded = (keys: ReadonlyArray<string>, fold: boolean) => {
    const next = new Set(folded);
    for (const key of keys) {
      if (fold) next.add(foldKey(key));
      else next.delete(foldKey(key));
    }
    setFolded(next);
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]));
    } catch {
      // Storage can be off in private windows; the fold still applies now.
    }
  };

  const changeGroupBy = (next: GroupBy) => {
    setGroupBy(next);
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

  const row = (
    thread: EnvironmentThreadShell,
    options: {
      readonly graph?: GraphRow<EnvironmentThreadShell>;
      readonly showProject?: boolean;
    } = {},
  ) => (
    <ThreadRow
      key={`${thread.environmentId}:${thread.id}`}
      thread={thread}
      graph={options.graph}
      preview={
        thread.environmentId === environmentId
          ? (inbox.data?.threadPreviews?.[thread.id] ?? "")
          : ""
      }
      project={options.showProject === false ? null : (projectsById.get(thread.projectId) ?? null)}
      ticket={topicTicket(thread, firstMessageTickets[thread.id])}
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

  /** Plain rows, or in Tree the top threads with their children under them. */
  const list = (threads: ReadonlyArray<EnvironmentThreadShell>, showProject = true): ReactNode =>
    tied === null
      ? threads.map((thread) => row(thread, { showProject }))
      : graphRows(threads, tied.childrenOf).map((graph) =>
          row(graph.thread, { graph, showProject }),
        );

  const onFilterKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape") return;
    setQuery("");
    event.currentTarget.blur();
  };

  return (
    <SidebarInset {...workspaceAreaProps("threads", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">{gt`Threads`}</h1>
        <span className="text-muted-foreground text-xs tabular-nums">{work.length}</span>
        <div className="ml-auto flex items-center gap-1.5">
          <label className="relative flex h-7 w-52 max-w-[36vw] items-center rounded-md text-muted-foreground hover:bg-accent/50 focus-within:bg-accent/50">
            <SearchIcon className="pointer-events-none absolute left-2 size-3.5" />
            <input
              ref={filterRef}
              value={query}
              aria-label={gt`Filter threads`}
              placeholder={gt`Filter threads`}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onFilterKey}
              className="h-full w-full bg-transparent pr-7 pl-7 text-foreground text-xs outline-none placeholder:text-muted-foreground"
            />
            {query === "" ? <Kbd className="pointer-events-none absolute right-1.5">/</Kbd> : null}
          </label>
          <SharedTooltipTrigger
            label={
              allFolded
                ? groupBy === "project"
                  ? gt`Unfold all projects`
                  : gt`Unfold all groups`
                : groupBy === "project"
                  ? gt`Fold all projects`
                  : gt`Fold all groups`
            }
            render={
              <Button
                size="icon-xs"
                variant="outline"
                disabled={orderedGroups.length === 0}
                aria-label={allFolded ? gt`Unfold all` : gt`Fold all`}
                onClick={() =>
                  changeFolded(
                    orderedGroups.map(([key]) => key),
                    !allFolded,
                  )
                }
              />
            }
          >
            {allFolded ? <ChevronsUpDownIcon /> : <ChevronsDownUpIcon />}
          </SharedTooltipTrigger>
          <Popover>
            <PopoverTrigger render={<Button size="xs" variant="outline" />}>
              <SlidersHorizontalIcon />
              {gt`Display`}
            </PopoverTrigger>
            <PopoverPopup side="bottom" align="end" padding="none" aria-label={gt`Display`}>
              <div className="flex w-72 flex-col p-1.5 text-sm">
                <div className="flex h-9 items-center gap-2 px-1.5">
                  <Rows3Icon className="size-4 text-muted-foreground" />
                  {gt`Grouping`}
                  <ToggleGroup
                    aria-label={gt`Group threads by`}
                    variant="segmented"
                    className="ml-auto"
                    value={[groupBy]}
                    onValueChange={(next) => {
                      const value = next[0];
                      if (value === "project" || value === "status") changeGroupBy(value);
                    }}
                  >
                    <Toggle value="status">{gt`Status`}</Toggle>
                    <Toggle value="project">{gt`Project`}</Toggle>
                  </ToggleGroup>
                </div>
                <label className="flex cursor-pointer items-center gap-2 px-1.5 py-2">
                  <ListTreeIcon className="size-4 shrink-0 self-start text-muted-foreground mt-0.5" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    {gt`Tree`}
                    <span className="text-muted-foreground text-xs">
                      {gt`Threads under the thread that started them`}
                    </span>
                  </span>
                  <Switch className="ml-auto" checked={tree} onCheckedChange={changeTree} />
                </label>
              </div>
            </PopoverPopup>
          </Popover>
        </div>
      </WorkspacePageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex w-full flex-col pb-10">
          {actions.notice === null ? null : (
            <div className="p-3">
              <Notice tone="error">{actions.notice}</Notice>
            </div>
          )}
          <TodayPanel
            today={today}
            last={linkedPriorities}
            threads={byId}
            busy={checkingIn}
            onCheckIn={checkIn}
            row={(thread) => row(thread)}
          />
          <Section title={gt`Starred`} count={topStarred.length}>
            {list(topStarred)}
          </Section>
          <Section
            title={gt`Waiting on you`}
            count={topWaiting.length}
            {...(needle === "" ? {} : { empty: gt`No matches.` })}
          >
            {list(topWaiting)}
          </Section>
          {orderedGroups.map(([key, members]) => (
            <Section
              key={`${groupBy}:${key}`}
              title={heading(key)}
              count={members.length}
              open={!folded.has(foldKey(key))}
              onOpenChange={(open) => changeFolded([key], !open)}
              {...(members.length > 0
                ? {}
                : { empty: needle === "" ? gt`No other chats yet.` : gt`No matches.` })}
            >
              {list(members, groupBy !== "project")}
            </Section>
          ))}
          <Section key={`settled:${groupBy}`} title={gt`Settled`} count={settled.length} folded>
            {settled.map((thread) => row(thread))}
          </Section>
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

const PRIORITY_STATUS = {
  todo: "idle",
  doing: "working",
  done: "done",
  dropped: "settled",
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
  const summary =
    props.today !== null
      ? items.length === 0
        ? gt`Nothing set for today.`
        : gt`${{ done }} of ${{ total: counted }} done`
      : props.last === null
        ? gt`No priorities yet. Home gathers what changed and proposes today's list.`
        : gt`No check-in yet · last ${{ date: props.last.date }}, ${{ done: lastDone }} of ${{ total: props.last.items.length }} done`;
  return (
    <section className="flex flex-col">
      <h2 className={SECTION_BAND_CLASS}>
        <SunIcon className="size-3.5 shrink-0 text-helios-needs" />
        {gt`Today`}
        <span className="min-w-0 truncate font-normal text-muted-foreground">{summary}</span>
        <Button
          size="xs"
          variant="ghost-muted"
          className="ms-auto"
          disabled={props.busy}
          onClick={() => setAsking((value) => !value)}
        >
          {gt`Check in`}
        </Button>
      </h2>
      {asking ? (
        <div className="border-b px-3 pb-2">
          <ReplyBox
            allowEmpty
            placeholder={gt`What must happen today? Optional: Enter sends`}
            onSend={props.onCheckIn}
            onClose={() => setAsking(false)}
          />
        </div>
      ) : null}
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
      <div className="flex h-9 items-center gap-2.5 px-3 text-sm">
        <span className="flex w-4 shrink-0 justify-center">
          <StatusGlyph status={PRIORITY_STATUS[item.status]} />
        </span>
        <span className="w-4 shrink-0 text-muted-foreground text-xs tabular-nums">
          {props.rank}
        </span>
        <span className={cn("min-w-0 truncate", item.status === "dropped" && "line-through")}>
          {item.title}
        </span>
        <span className="min-w-0 flex-1 basis-0 truncate text-muted-foreground">
          {item.why ?? ""}
        </span>
        {item.links.map((link) => (
          <a
            key={link.url}
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className={cn(CHIP_CLASS, "hover:text-foreground")}
          >
            {link.label}
            <ExternalLinkIcon className="size-3" />
          </a>
        ))}
      </div>
      {linked.length === 0 ? null : (
        <div className="flex flex-col pl-6">{linked.map((thread) => props.row(thread))}</div>
      )}
    </div>
  );
}

const CHIP_CLASS =
  "inline-flex h-5 max-w-40 shrink-0 items-center gap-1 rounded-full border px-2 text-muted-foreground text-xs";

/** "NN-2327: Update PR" reads "Update PR" when the ticket column already shows NN-2327. */
const withoutTicket = (title: string, ticket: string | undefined) => {
  if (ticket === undefined || !title.toUpperCase().startsWith(ticket.toUpperCase())) return title;
  const rest = title.slice(ticket.length).replace(/^\s*[:\-–—]\s*/, "");
  return rest === "" ? title : rest.charAt(0).toUpperCase() + rest.slice(1);
};

function ThreadRow(props: {
  readonly thread: EnvironmentThreadShell;
  readonly preview: string;
  readonly project: EnvironmentProject | null;
  readonly ticket: ThreadTicket | null;
  /** Set while the thread's latest turn is the one Helios resumed after a restart. */
  readonly resumedAt: string | null;
  /** Set in Tree: the row's place under the thread that started it. */
  readonly graph?: GraphRow<EnvironmentThreadShell> | undefined;
  readonly onOpen: (beside: boolean) => void;
  readonly onRename: ((title: string) => void) | undefined;
  readonly onAnswer: (answer: ThreadAnswer) => Promise<boolean>;
  readonly onStar: () => void;
  readonly onSettle: () => void;
  readonly onUnsettle: () => void;
  readonly onArchive: () => void;
}) {
  const gt = useGT();
  const [replying, setReplying] = useState(false);
  const [draftTitle, setDraftTitle] = useState<string | null>(null);
  const { thread, onRename } = props;
  const waiting = needsUser(thread);
  const settled = isSettled(thread);
  const starred = thread.pinnedAt !== null;
  const pr = thread.linkedPullRequest ?? thread.branchPullRequest ?? null;
  const title = withoutTicket(thread.title, props.ticket?.id);
  const preview = props.preview === title || props.preview === thread.title ? "" : props.preview;
  const indent = (props.graph?.depth ?? 0) * LANE_STEP;
  return (
    <div className="@container/thread-row flex flex-col">
      <div
        {...(draftTitle === null
          ? rowLinkProps(
              thread.title,
              props.onOpen,
              onRename === undefined ? undefined : () => setDraftTitle(thread.title),
            )
          : {})}
        className={cn(
          "group/row relative flex h-9 shrink-0 items-center gap-2 ps-3 pe-2 text-sm",
          ROW_LINK_CLASS,
        )}
      >
        {props.graph === undefined ? null : <TreeLines graph={props.graph} />}
        <span className="flex w-4 shrink-0 justify-center" style={{ marginInlineStart: indent }}>
          <ThreadLeadIcon thread={thread} ticketId={props.ticket?.id ?? null} />
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {onRename === undefined || draftTitle === null ? (
            <span
              className={cn(
                "min-w-0 truncate",
                preview !== "" && "@min-[32rem]/thread-row:max-w-[62%]",
                settled && "text-muted-foreground",
              )}
            >
              {title}
            </span>
          ) : (
            <span className="flex min-w-0 max-w-full [&>input]:field-sizing-content [&>input]:min-w-16 [&>input]:flex-none [&>input]:max-w-full">
              <ThreadRenameInput
                title={draftTitle}
                onTitleChange={setDraftTitle}
                onCommit={() => {
                  setDraftTitle(null);
                  onRename(draftTitle);
                }}
                onCancel={() => setDraftTitle(null)}
                className={RENAME_FIELD_CLASS}
              />
            </span>
          )}
          {waiting ? <RiskIcon risk={threadRisk(thread)} /> : null}
          {preview === "" || draftTitle !== null ? null : (
            <span className="hidden min-w-0 flex-1 truncate text-muted-foreground text-xs @min-[32rem]/thread-row:block">
              {preview}
            </span>
          )}
        </div>
        {props.resumedAt === null ? null : (
          <SharedTooltipTrigger
            label={gt`Helios resumed this thread after a restart, ${{ time: timeAgo(props.resumedAt) }}`}
            render={
              <span className="shrink-0 cursor-default rounded bg-muted px-1 text-muted-foreground text-xs" />
            }
          >
            {gt`Resumed`}
          </SharedTooltipTrigger>
        )}
        {props.ticket === null ? null : (
          <span className="shrink-0 text-muted-foreground text-xs">
            <TicketLink ticket={props.ticket} />
          </span>
        )}
        {pr === null ? null : (
          <span className={CHIP_CLASS}>
            <PullRequestBadge environmentId={thread.environmentId} pullRequest={pr} />
          </span>
        )}
        {props.project === null ? null : (
          <span className={cn(CHIP_CLASS, "hidden @min-[37rem]/thread-row:inline-flex")}>
            <ProjectFavicon project={props.project} className="size-3" />
            <span className="truncate">{props.project.title}</span>
          </span>
        )}
        <span className="w-9 shrink-0 text-end text-muted-foreground text-xs tabular-nums group-focus-within/row:hidden group-hover/row:hidden pointer-coarse:hidden">
          {shortAge(thread.updatedAt)}
        </span>
        <div className="hidden shrink-0 items-center group-focus-within/row:flex group-hover/row:flex pointer-coarse:flex">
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
            <StarIcon className={cn(starred && "fill-helios-needs text-helios-needs")} />
          </IconAction>
          <IconAction
            label={gt`Split`}
            tooltip={gt`Split: open in a pane next to the current view (Cmd-click a row)`}
            onClick={() => props.onOpen(true)}
          >
            <Columns2Icon />
          </IconAction>
          {settled ? (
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
      {replying ? (
        <div className="pe-3 pb-2" style={{ paddingInlineStart: indent + TITLE_START }}>
          <ReplyBox
            onSend={(text) => props.onAnswer({ text })}
            onClose={() => setReplying(false)}
          />
        </div>
      ) : null}
    </div>
  );
}

const LANE_STEP = 18;
const STATUS_CENTER = 20;
const TITLE_START = 36;
const laneX = (depth: number) => STATUS_CENTER + depth * LANE_STEP;

function TreeLines(props: { readonly graph: GraphRow<EnvironmentThreadShell> }) {
  const { depth, from, through, down } = props.graph;
  const line = "pointer-events-none absolute border-helios-quiet/35";
  return (
    <>
      {through.map((level) => (
        <span
          key={level}
          aria-hidden
          className={cn(line, "inset-y-0 border-s")}
          style={{ insetInlineStart: laneX(level) }}
        />
      ))}
      {from === null ? null : (
        <span
          aria-hidden
          className={cn(line, "top-0 h-[18px] rounded-es border-b border-s")}
          style={{ insetInlineStart: laneX(from), width: laneX(depth) - 11 - laneX(from) }}
        />
      )}
      {down ? (
        <span
          aria-hidden
          className={cn(line, "top-[27px] bottom-0 border-s")}
          style={{ insetInlineStart: laneX(depth) }}
        />
      ) : null}
    </>
  );
}
