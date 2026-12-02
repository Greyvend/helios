import { Link, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { CalendarClockIcon, InboxIcon, ListTodoIcon, SunIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "~/components/pullRequest/pullRequestListPreferences";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "~/components/ui/sidebar";
import { cn } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { buildThreadRouteParams } from "~/threadRoutes";
import { HeliosUpdateRow } from "./HeliosUpdate";
import { isInboxItem } from "./InboxPage";
import {
  heliosInboxLive,
  isLiveThread,
  isOrchestrator,
  isSystemThread,
  needsUser,
  pickOrchestrator,
} from "./state";

function Count({ value, tone }: { value: number; tone: "attention" | "muted" }) {
  if (value === 0) return null;
  return (
    <span
      className={cn(
        "ml-auto rounded-full px-1.5 text-2xs tabular-nums leading-5",
        tone === "attention" ? "bg-warning/16 text-warning-foreground" : "text-muted-foreground",
      )}
    >
      {value}
    </span>
  );
}

function NavRow(props: {
  readonly to: ReactElement;
  readonly active: boolean;
  readonly icon: ReactNode;
  readonly label: string;
  readonly trailing?: ReactNode;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="sm" isActive={props.active} render={props.to}>
        {props.icon}
        <span className="truncate">{props.label}</span>
        {props.trailing}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** Helios's own entries above the thread list: the orchestrator first, then the work views. */
export function HeliosNav() {
  const gt = useGT();
  const pathname = useLocation({ select: (location) => location.pathname });
  const environmentId = usePrimaryEnvironmentId();
  const threads = useQuietThreadShells();
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const orchestrator = pickOrchestrator(threads);
  const waiting = threads.filter(
    (thread) =>
      isLiveThread(thread) &&
      !isSystemThread(thread) &&
      !isOrchestrator(thread) &&
      needsUser(thread),
  ).length;
  const open = inbox.data?.items.filter((item) => item.state === "open") ?? [];
  const openItems = open.filter(isInboxItem).length;
  const desktopWaiting = open.length - openItems;
  const appUpdate = inbox.data?.appUpdate ?? null;
  const orchestratorPath =
    orchestrator === null ? null : `/${orchestrator.environmentId}/${orchestrator.id}`;

  return (
    <div className="mb-1 border-b border-sidebar-border pb-1.5">
      <SidebarMenu>
        <NavRow
          active={
            orchestratorPath !== null ? pathname === orchestratorPath : pathname === "/orchestrator"
          }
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
              <Link to="/orchestrator" />
            ) : (
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams({
                  environmentId: orchestrator.environmentId,
                  threadId: orchestrator.id,
                })}
              />
            )
          }
        />
        <NavRow
          active={pathname === "/inbox"}
          icon={<InboxIcon />}
          label={gt("Inbox")}
          to={<Link to="/inbox" />}
          trailing={<Count value={openItems} tone="attention" />}
        />
        <NavRow
          active={pathname === "/threads"}
          icon={<ListTodoIcon />}
          label={gt("Threads")}
          to={<Link to="/threads" />}
          trailing={<Count value={waiting + desktopWaiting} tone="attention" />}
        />
        <NavRow
          active={pathname === "/schedules"}
          icon={<CalendarClockIcon />}
          label={gt("Schedules")}
          to={<Link to="/schedules" />}
        />
        <NavRow
          active={pathname === "/pull-requests"}
          icon={<PullRequestGlyph.pullRequest />}
          label={gt("Pull requests")}
          to={<Link to="/pull-requests" search={readPullRequestListPreferences()} />}
        />
        {environmentId === null || appUpdate === null ? null : (
          <HeliosUpdateRow environmentId={environmentId} update={appUpdate} />
        )}
      </SidebarMenu>
    </div>
  );
}
