import type { EnvironmentId, HeliosJobReport, ScheduledTask } from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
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

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function useDescribeSchedule() {
  const gt = useGT();
  return (task: ScheduledTask): string => {
    const schedule = task.schedule;
    switch (schedule.type) {
      case "interval": {
        const minutes = Math.round(schedule.everyMs / 60_000);
        return minutes % 60 === 0
          ? gt("Every {count, plural, =1 {hour} other {{count} hours}}", { count: minutes / 60 })
          : gt("Every {count} min", { count: minutes });
      }
      case "fixed_time": {
        const days =
          schedule.weekdays === undefined || schedule.weekdays.length === 7
            ? gt("Daily")
            : schedule.weekdays.map((day) => WEEKDAYS[day]).join(", ");
        return gt("{days} at {time}", { days, time: schedule.timeOfDay });
      }
      case "once":
        return gt("Once, {when}", { when: new Date(schedule.runAt).toLocaleString() });
      default:
        return gt("On webhook");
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
        <h1 className="truncate font-medium text-sm">{gt("Schedules")}</h1>
        <span className="text-muted-foreground text-xs tabular-nums">{list.length}</span>
        <div className="ml-auto flex items-center gap-3 text-xs">
          <Link to="/workflows" className="text-muted-foreground hover:text-foreground">
            {gt("Workflows")}
          </Link>
          <Link
            to="/settings/scheduled-tasks"
            className="text-muted-foreground hover:text-foreground"
          >
            {gt("Edit in settings")}
          </Link>
        </div>
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-2 px-4 py-5">
          {list.length === 0 ? (
            <p className="py-16 text-center text-muted-foreground text-sm">
              {gt(
                "Nothing is scheduled. Ask the orchestrator to set up the inbox scan and autopilot.",
              )}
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
  return (
    <div className={cn("flex flex-col gap-2 rounded-lg border p-3", !task.enabled && "opacity-60")}>
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "size-2 shrink-0 rounded-full",
            thread?.runtime?.status === "running"
              ? "animate-pulse bg-info"
              : failed
                ? "bg-destructive"
                : task.lastRunStatus === "succeeded"
                  ? "bg-success"
                  : "bg-muted-foreground/40",
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-sm">{task.title}</div>
          <div className="text-muted-foreground text-xs">
            {props.schedule}
            {task.lastRunAt === null ? null : (
              <> · {gt("last {when}", { when: timeAgo(task.lastRunAt) })}</>
            )}
            {task.enabled && task.nextRunAt !== null ? (
              <> · {gt("next {when}", { when: timeAgo(task.nextRunAt) })}</>
            ) : null}
            {" · "}
            {gt("{count, plural, =1 {1 run} other {{count} runs}}", { count: task.runCount })}
          </div>
        </div>
        {thread === null || task.threadId === null ? null : (
          <IconAction
            label={gt("Open its thread")}
            tooltip={gt("Open the thread this job runs in")}
            onClick={() => task.threadId !== null && props.onOpenThread(task.threadId)}
          >
            <MessageSquareIcon />
          </IconAction>
        )}
        <IconAction
          label={gt("Run now")}
          tooltip={gt("Run now, outside its schedule")}
          disabled={props.running || thread?.runtime?.status === "running"}
          onClick={props.onRun}
        >
          <PlayIcon />
        </IconAction>
        <SharedTooltipTrigger
          label={task.enabled ? gt("On: runs on its schedule") : gt("Off: does not run")}
          render={
            <Switch
              aria-label={gt("Enabled")}
              checked={task.enabled}
              onCheckedChange={props.onToggle}
            />
          }
        />
      </div>
      {failed && task.lastRunError !== null ? (
        <p className="text-destructive-foreground text-xs">{task.lastRunError}</p>
      ) : props.report !== null ? (
        <p className="line-clamp-2 text-muted-foreground text-xs">
          {props.report.summary} <span className="opacity-60">· {timeAgo(props.report.at)}</span>
        </p>
      ) : null}
    </div>
  );
}
