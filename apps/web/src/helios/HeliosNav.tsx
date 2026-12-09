import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Link, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  CalendarClockIcon,
  ListChecksIcon,
  ListTodoIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
} from "lucide-react";
import {
  cloneElement,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  useEffect,
} from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "~/components/pullRequest/pullRequestListPreferences";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { isElectron } from "~/env";
import { shortcutLabelForCommand } from "~/keybindings";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { buildThreadRouteParams } from "~/threadRoutes";
import { TitlebarSlots } from "./titlebarSlots";
import { ActivityCenter } from "./ActivityCenter";
import { markThreadActivityRead, useUnreadActivity } from "./activity";
import { ThreadUndoNotice } from "./ThreadUndoNotice";
import { HeliosBrandMark } from "./HeliosBrandMark";
import { HeliosUpdateButton } from "./HeliosUpdate";
import { useCompactNav } from "./navFit";
import {
  heliosInboxLive,
  isThreadWork,
  needsUser,
  pickOrchestrator,
  workspaceThreads,
} from "./state";

function Count({ value, compact }: { value: number; compact?: boolean }) {
  if (value === 0) return null;
  return (
    <span
      className={cn(
        "rounded-full bg-warning/16 px-1 text-3xs leading-3 text-warning-foreground tabular-nums",
        compact && "absolute top-0.5 right-0 bg-warning/24",
      )}
    >
      {value}
    </span>
  );
}

function NavLink(props: {
  readonly to: ReactElement<ComponentProps<"a">>;
  readonly active: boolean;
  readonly compact: boolean;
  readonly icon: ReactNode;
  readonly iconClass: string;
  readonly label: string;
  readonly count?: number;
}) {
  const link = cloneElement(
    props.to,
    {
      className: cn(
        "relative isolate inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium text-muted-foreground outline-none before:pointer-events-none before:absolute before:inset-x-0.5 before:inset-y-1 before:-z-10 before:rounded-md hover:text-foreground hover:before:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:before:inset-y-1.5",
        props.compact && "min-w-9",
        props.active && "text-foreground before:bg-foreground/10 hover:before:bg-foreground/10",
      ),
      "aria-label": props.compact ? props.label : undefined,
      "aria-current": props.active ? "page" : undefined,
    },
    <span aria-hidden className={cn("inline-flex [&_svg]:size-3.5", props.iconClass)}>
      {props.icon}
    </span>,
    props.compact ? null : <span>{props.label}</span>,
    <Count value={props.count ?? 0} compact={props.compact} />,
  );
  return props.compact ? (
    <SharedTooltipTrigger render={link} label={props.label} side="bottom" />
  ) : (
    link
  );
}

export function HeliosNav(props: {
  readonly inert: boolean;
  readonly threadRef: ScopedThreadRef | null;
  readonly paneControl: ReactNode;
  readonly onNavigate: () => void;
}) {
  const gt = useGT();
  const { compact, headerRef } = useCompactNav();
  const pathname = useLocation({ select: (location) => location.pathname });
  const environmentId = usePrimaryEnvironmentId();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const shortcut = shortcutLabelForCommand(keybindings, "commandPalette.toggle");
  const threads = useQuietThreadShells();
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const orchestrator = pickOrchestrator(threads);
  const items = inbox.data?.items ?? [];
  const waiting = workspaceThreads(threads, environmentId, inbox.data).filter(needsUser);
  const waitingItems = items.filter((item) => item.state === "open" && isThreadWork(item)).length;
  const appUpdate = inbox.data?.appUpdate ?? null;
  const homeActive =
    pathname === "/" ||
    pathname === "/orchestrator" ||
    (orchestrator !== null &&
      props.threadRef?.environmentId === orchestrator.environmentId &&
      props.threadRef.threadId === orchestrator.id);
  const homeLit = useUnreadActivity(orchestrator?.id ?? null) && !homeActive;
  const viewedId = props.threadRef?.threadId ?? null;
  const viewedUnread = useUnreadActivity(viewedId);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the activity list is a local-storage store outside React; opening a thread marks its news seen
  useEffect(() => {
    if (viewedUnread && viewedId !== null) markThreadActivityRead(viewedId);
  }, [viewedUnread, viewedId]);

  return (
    <header
      ref={headerRef}
      inert={props.inert}
      data-helios-nav-compact={compact ? "" : undefined}
      className={cn(
        "relative z-10 grid h-(--helios-nav-height) shrink-0 grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)] items-center gap-x-2 border-b bg-muted/40",
        isElectron && "drag-region",
      )}
    >
      <div
        data-helios-nav-left
        className="flex min-w-0 items-center gap-2 pl-(--workspace-controls-left)"
      >
        <HeliosBrandMark onBackdrop={false} />
        <ThreadUndoNotice />
      </div>
      <nav
        {...workspaceAreaProps("navigation", 0.5)}
        aria-label={gt`Workspace navigation`}
        data-drag-region-clipped-no-drag=""
        data-helios-nav-tabs
        className="flex min-w-0 items-center gap-0.5 overflow-x-auto"
      >
        <NavLink
          compact={compact}
          active={homeActive}
          icon={<SunIcon data-helios-lit={homeLit ? "" : undefined} />}
          iconClass={
            orchestrator !== null && needsUser(orchestrator)
              ? "text-warning-foreground"
              : "text-warning-foreground/80"
          }
          label={gt`Home`}
          to={
            orchestrator === null ? (
              <Link to="/orchestrator" onClick={props.onNavigate} />
            ) : (
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams({
                  environmentId: orchestrator.environmentId,
                  threadId: orchestrator.id,
                })}
                onClick={props.onNavigate}
              />
            )
          }
        />
        <NavLink
          compact={compact}
          active={pathname === "/inbox"}
          icon={<ListChecksIcon />}
          iconClass="text-info-foreground"
          label={gt`To-do`}
          to={<Link to="/inbox" onClick={props.onNavigate} />}
          count={waitingItems}
        />
        <NavLink
          compact={compact}
          active={pathname === "/threads"}
          icon={<ListTodoIcon />}
          iconClass="text-primary"
          label={gt`Threads`}
          to={<Link to="/threads" onClick={props.onNavigate} />}
          count={waiting.length}
        />
        <NavLink
          compact={compact}
          active={pathname === "/schedules"}
          icon={<CalendarClockIcon />}
          iconClass="text-success-foreground"
          label={gt`Schedules`}
          to={<Link to="/schedules" onClick={props.onNavigate} />}
        />
        <NavLink
          compact={compact}
          active={pathname === "/pull-requests"}
          icon={<PullRequestGlyph.pullRequest />}
          iconClass="text-info-foreground/75"
          label={gt`Pull requests`}
          to={
            <Link
              to="/pull-requests"
              search={readPullRequestListPreferences()}
              onClick={props.onNavigate}
            />
          }
        />
      </nav>
      {/* The column is wide and stays draggable; only the buttons' own strip is not. */}
      <div data-helios-nav-right className="flex justify-end pr-(--workspace-controls-right)">
        <div className="flex items-center gap-0.5 [-webkit-app-region:no-drag]">
          {props.paneControl}
          {environmentId === null || appUpdate === null ? null : (
            <HeliosUpdateButton environmentId={environmentId} update={appUpdate} />
          )}
          <SharedTooltipTrigger
            label={shortcut ? gt`Jump to (${{ shortcut }})` : gt`Jump to`}
            side="bottom"
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={gt`Jump to`}
                onClick={() => openCommandPalette()}
              />
            }
          >
            <SearchIcon />
          </SharedTooltipTrigger>
          <Button
            variant="ghost"
            size="icon-xs"
            render={<Link to="/settings" />}
            aria-label={gt`Settings`}
            title={gt`Settings`}
          >
            <SettingsIcon />
          </Button>
          <ActivityCenter />
          <TitlebarSlots />
        </div>
      </div>
    </header>
  );
}
