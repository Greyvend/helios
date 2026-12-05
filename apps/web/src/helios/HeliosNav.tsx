import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Link, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  CalendarClockIcon,
  InboxIcon,
  ListTodoIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "~/components/pullRequest/pullRequestListPreferences";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { isElectron } from "~/env";
import { shortcutLabelForCommand } from "~/keybindings";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { buildThreadRouteParams } from "~/threadRoutes";
import { ActivityCenter } from "./ActivityCenter";
import { ThreadUndoNotice } from "./ThreadUndoNotice";
import { HeliosBrandMark } from "./HeliosBrandMark";
import { HeliosUpdateButton } from "./HeliosUpdate";
import { heliosInboxLive, needsUser, pickOrchestrator, waitingOnUser } from "./state";

function Count({ value }: { value: number }) {
  if (value === 0) return null;
  return (
    <span className="rounded-full bg-warning/16 px-1.5 text-2xs leading-4 text-warning-foreground tabular-nums">
      {value}
    </span>
  );
}

function NavLink(props: {
  readonly to: ReactElement;
  readonly active: boolean;
  readonly icon: ReactNode;
  readonly label: string;
  readonly shortLabel?: string;
  readonly trailing?: ReactNode;
}) {
  return (
    <Button
      render={props.to}
      variant={props.active ? "secondary" : "ghost"}
      size="xs"
      aria-label={props.shortLabel ? props.label : undefined}
      aria-current={props.active ? "page" : undefined}
    >
      <span className="hidden sm:inline-flex">{props.icon}</span>
      {props.shortLabel ? (
        <>
          <span className="hidden min-[380px]:inline">{props.label}</span>
          <span className="min-[380px]:hidden">{props.shortLabel}</span>
        </>
      ) : (
        <span>{props.label}</span>
      )}
      {props.trailing}
    </Button>
  );
}

export function HeliosNav(props: {
  readonly inert: boolean;
  readonly threadRef: ScopedThreadRef | null;
  readonly paneControl: ReactNode;
  readonly onNavigate: () => void;
}) {
  const gt = useGT();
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
  const waiting = waitingOnUser(threads, items);
  const openItems = items.filter((item) => item.state === "open").length;
  const appUpdate = inbox.data?.appUpdate ?? null;
  const homeActive =
    pathname === "/" ||
    pathname === "/orchestrator" ||
    (orchestrator !== null &&
      props.threadRef?.environmentId === orchestrator.environmentId &&
      props.threadRef.threadId === orchestrator.id);

  return (
    <header
      inert={props.inert}
      className={cn(
        "relative z-10 grid h-(--helios-nav-height) shrink-0 grid-cols-[minmax(0,1fr)_auto] grid-rows-[var(--workspace-topbar-height)_minmax(0,1fr)] items-center gap-x-2 border-b bg-muted/40 @min-[880px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] @min-[880px]:grid-rows-none",
        isElectron && "drag-region",
      )}
    >
      <div className="flex min-w-0 items-center gap-2 pl-(--workspace-controls-left)">
        <HeliosBrandMark onBackdrop={false} />
        <ThreadUndoNotice />
      </div>
      <nav
        {...workspaceAreaProps("navigation", 0.5)}
        aria-label={gt("Workspace navigation")}
        data-drag-region-clipped-no-drag=""
        className="col-span-2 row-start-2 flex min-w-0 items-center gap-0.5 overflow-x-auto pr-safe pl-safe max-sm:justify-between @min-[880px]:col-span-1 @min-[880px]:col-start-2 @min-[880px]:row-start-1"
      >
        <NavLink
          active={homeActive}
          icon={
            <SunIcon
              className={cn(
                orchestrator !== null && needsUser(orchestrator) && "text-warning-foreground",
              )}
            />
          }
          label={gt("Home")}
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
          active={pathname === "/inbox"}
          icon={<InboxIcon />}
          label={gt("Inbox")}
          to={<Link to="/inbox" onClick={props.onNavigate} />}
          trailing={<Count value={openItems} />}
        />
        <NavLink
          active={pathname === "/threads"}
          icon={<ListTodoIcon />}
          label={gt("Threads")}
          to={<Link to="/threads" onClick={props.onNavigate} />}
          trailing={<Count value={waiting.requests.length + waiting.threads.length} />}
        />
        <NavLink
          active={pathname === "/schedules"}
          icon={<CalendarClockIcon />}
          label={gt("Schedules")}
          to={<Link to="/schedules" onClick={props.onNavigate} />}
        />
        <NavLink
          active={pathname === "/pull-requests"}
          icon={<PullRequestGlyph.pullRequest />}
          label={gt("Pull requests")}
          shortLabel={gt("PRs", { $context: "navigation tab, pull requests" })}
          to={
            <Link
              to="/pull-requests"
              search={readPullRequestListPreferences()}
              onClick={props.onNavigate}
            />
          }
        />
      </nav>
      <div className="col-start-2 row-start-1 flex items-center justify-end gap-0.5 pr-(--workspace-controls-right) [-webkit-app-region:no-drag] @min-[880px]:col-start-3">
        {props.paneControl}
        {environmentId === null || appUpdate === null ? null : (
          <HeliosUpdateButton environmentId={environmentId} update={appUpdate} />
        )}
        <Button
          variant="ghost"
          size="xs"
          aria-label={gt("Jump to")}
          title={shortcut ? gt("Jump to ({shortcut})", { shortcut }) : gt("Jump to")}
          onClick={() => openCommandPalette()}
        >
          <SearchIcon />
          <span className="hidden min-[460px]:inline">{gt("Jump to")}</span>
          {shortcut ? (
            <span className="hidden lg:inline-flex">
              <Kbd>{shortcut}</Kbd>
            </span>
          ) : null}
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          render={<Link to="/settings" />}
          aria-label={gt("Settings")}
          title={gt("Settings")}
        >
          <SettingsIcon />
        </Button>
        <ActivityCenter />
      </div>
    </header>
  );
}
