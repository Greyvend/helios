import type { EnvironmentId, HeliosJobReport, ScheduledTask } from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { part, plural, useGT } from "gt-react";
import { MessageSquareIcon, PlayIcon } from "lucide-react";
import { useState } from "react";

import { SidebarInset } from "~/components/ui/sidebar";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Switch } from "~/components/ui/switch";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useThreadShell } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { IconAction } from "./ListParts";
import { heliosInboxLive, timeAgo } from "./state";
import { StatusGlyph } from "./StatusIcon";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function useDescribeSchedule() {
  const gt = useGT();
  return (task: ScheduledTask): string => {
    const schedule = task.schedule;
    switch (schedule.type) {
      case "interval": {
        const minutes = Math.round(schedule.everyMs / 60_000);
        return minutes % 60 === 0
          ? gt`${plural(
              { count: minutes / 60 },
              { "=1": "Every hour", other: part`Every ${{ count: minutes / 60 }} hours` },
            )}`
          : gt`Every ${{ count: minutes }} min`;
      }
      case "fixed_time": {
        const days =
          schedule.weekdays === undefined || schedule.weekdays.length === 7
            ? gt`Daily`
            : schedule.weekdays.map((day) => WEEKDAYS[day]).join(", ");
        return gt`${{ days }} at ${{ time: schedule.timeOfDay }}`;
      }
      case "once":
        return gt`Once, ${{ when: new Date(schedule.runAt).toLocaleString() }}`;
      default:
        return gt`On webhook`;
    }
  };
}

/** Every recurring job in one place, with what it last found, so none needs a chat kept open. */
export function SchedulesPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const describe = useDescribeSchedule();
  const environmentId = usePrimaryEnvironmentId();
  const tasks = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const reports = new Map((inbox.data?.jobs ?? []).map((report) => [report.job, report]));
  const toggle = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "helios schedule enabled",
  });
  const runNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "helios schedule run now",
  });
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());

  const list = (tasks.data?.tasks ?? []).toSorted(
    (a, b) => Number(b.enabled) - Number(a.enabled) || a.title.localeCompare(b.title),
  );

  const run = async (task: ScheduledTask) => {
    if (environmentId === null) return;
    setRunning((current) => new Set(current).add(task.id));
    await runNow({ environmentId, input: { id: task.id } });
    setRunning((current) => {
      const next = new Set(current);
      next.delete(task.id);
      return next;
    });
  };

  return (
    <SidebarInset {...workspaceAreaProps("schedules", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">{gt`Schedules`}</h1>
        <span className="text-muted-foreground text-xs tabular-nums">{list.length}</span>
        <div className="ml-auto flex items-center gap-3 text-xs">
          <Link to="/workflows" className="text-muted-foreground hover:text-foreground">
            {gt`Workflows`}
          </Link>
          <Link
            to="/settings/scheduled-tasks"
            className="text-muted-foreground hover:text-foreground"
          >
            {gt`Edit in settings`}
          </Link>
        </div>
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="flex w-full flex-col py-1">
          {list.length === 0 ? (
            <p className="py-16 text-center text-muted-foreground text-sm">
              {gt`No scheduled tasks`}
            </p>
          ) : null}
          {list.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              report={reports.get(task.title) ?? null}
              environmentId={environmentId}
              schedule={describe(task)}
              running={running.has(task.id)}
              onRun={() => void run(task)}
              onToggle={(enabled) =>
                environmentId === null
                  ? undefined
                  : void toggle({ environmentId, input: { id: task.id, enabled } })
              }
              onOpenThread={(threadId) =>
                environmentId === null
                  ? undefined
                  : void navigate({
                      to: "/$environmentId/$threadId",
                      params: buildThreadRouteParams({ environmentId, threadId }),
                    })
              }
            />
          ))}
        </div>
      </div>
    </SidebarInset>
  );
}

function TaskRow(props: {
  readonly task: ScheduledTask;
  readonly report: HeliosJobReport | null;
  readonly environmentId: EnvironmentId | null;
  readonly schedule: string;
  readonly running: boolean;
  readonly onRun: () => void;
  readonly onToggle: (enabled: boolean) => void;
  readonly onOpenThread: (threadId: NonNullable<ScheduledTask["threadId"]>) => void;
}) {
  const gt = useGT();
  const { task } = props;
  // Looked up by id: the thread list hides scheduled jobs' threads, this row should not.
  const thread = useThreadShell(
    props.environmentId === null || task.threadId === null
      ? null
      : { environmentId: props.environmentId, threadId: task.threadId },
  );
  const failed = task.lastRunStatus === "failed";
  const status =
    thread?.runtime?.status === "running"
      ? "working"
      : failed
        ? "failed"
        : task.lastRunStatus === "succeeded"
          ? "done"
          : "idle";
  const note = failed ? task.lastRunError : (props.report?.summary ?? null);
  const runs = [
    task.lastRunAt === null ? null : gt`last ${{ when: timeAgo(task.lastRunAt) }}`,
    task.enabled && task.nextRunAt !== null ? gt`next ${{ when: timeAgo(task.nextRunAt) }}` : null,
    gt`${plural(
      { count: task.runCount },
      { "=1": "1 run", other: part`${{ count: task.runCount }} runs` },
    )}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      className={cn(
        "group/row flex h-9 items-center gap-2.5 pr-2 pl-3 text-sm hover:bg-accent/50",
        !task.enabled && "opacity-60",
      )}
    >
      <StatusGlyph status={status} />
      <span className="min-w-0 shrink truncate">{task.title}</span>
      {note === null ? (
        <span className="flex-1" />
      ) : (
        <SharedTooltipTrigger
          label={props.report === null || failed ? note : `${note} · ${timeAgo(props.report.at)}`}
          render={
            <span
              className={cn(
                "min-w-0 flex-1 basis-0 truncate",
                failed ? "text-helios-failed" : "text-muted-foreground",
              )}
            />
          }
        >
          {note}
        </SharedTooltipTrigger>
      )}
      <SharedTooltipTrigger
        label={runs}
        render={<span className="shrink-0 cursor-default text-muted-foreground text-xs" />}
      >
        {props.schedule}
      </SharedTooltipTrigger>
      <span className="w-24 shrink-0 truncate text-end text-muted-foreground text-xs">
        {task.enabled && task.nextRunAt !== null ? timeAgo(task.nextRunAt) : ""}
      </span>
      {thread === null || task.threadId === null ? null : (
        <IconAction
          label={gt`Open its thread`}
          tooltip={gt`Open the thread this job runs in`}
          onClick={() => task.threadId !== null && props.onOpenThread(task.threadId)}
        >
          <MessageSquareIcon />
        </IconAction>
      )}
      <IconAction
        label={gt`Run now`}
        tooltip={gt`Run now, outside its schedule`}
        disabled={props.running || thread?.runtime?.status === "running"}
        onClick={props.onRun}
      >
        <PlayIcon />
      </IconAction>
      <SharedTooltipTrigger
        label={task.enabled ? gt`On: runs on its schedule` : gt`Off: does not run`}
        render={
          <Switch
            aria-label={gt`Enabled`}
            checked={task.enabled}
            onCheckedChange={props.onToggle}
          />
        }
      />
    </div>
  );
}
