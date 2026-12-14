import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import type { EnvironmentId, HeliosJobReport, ScheduledTask } from "@t3tools/contracts";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import { part, plural, useGT } from "gt-react";
import { InboxIcon, PencilIcon, PlayIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import {
  ScheduledTaskEditorDialog,
  WebhookDeliveriesDialog,
} from "~/components/settings/ScheduledTasksSettings";
import { SettingsScopeProvider } from "~/components/settings/SettingsScopeContext";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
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
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { IconAction, ROW_LINK_CLASS, rowLinkProps } from "./ListParts";
import { openPane } from "./panes";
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

/**
 * Every recurring job in one place, with what it last found, so none needs a chat kept open. Jobs
 * are edited here, not in Settings: a row opens its thread, and its buttons edit, run or delete it.
 */
export function SchedulesPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const target = useSearch({ from: "/_chat/schedules" });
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
  const remove = useAtomCommand(serverEnvironment.deleteScheduledTask, {
    label: "helios schedule delete",
  });
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  // undefined: closed; null: a new schedule; a task: that task's editor.
  const [editor, setEditor] = useState<ScheduledTask | null | undefined>(undefined);
  const [deliveries, setDeliveries] = useState<ScheduledTask | null>(null);

  const list = (tasks.data?.tasks ?? []).toSorted(
    (a, b) => Number(b.enabled) - Number(a.enabled) || a.title.localeCompare(b.title),
  );

  // A link to a task's editor (from a chat, or the old Settings page) opens it once it loads.
  const [openedLink, setOpenedLink] = useState<string | undefined>();
  const linked =
    target.taskId === undefined ? undefined : list.find((task) => task.id === target.taskId);
  if (linked !== undefined && openedLink !== linked.id) {
    setOpenedLink(linked.id);
    if (editor === undefined) setEditor(linked);
  }
  const closeEditor = () => {
    setEditor(undefined);
    if (target.taskId !== undefined) void navigate({ to: "/schedules", search: {}, replace: true });
  };

  const failed = (result: AtomCommandResult<unknown, unknown>) => {
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt`Could not update the schedule`,
        description: String(squashAtomCommandFailure(result)),
      }),
    );
  };

  const run = async (task: ScheduledTask) => {
    if (environmentId === null) return;
    setRunning((current) => new Set(current).add(task.id));
    failed(await runNow({ environmentId, input: { id: task.id } }));
    setRunning((current) => {
      const next = new Set(current);
      next.delete(task.id);
      return next;
    });
  };

  const erase = async (task: ScheduledTask) => {
    if (environmentId === null) return;
    if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    const message = `${gt`Delete "${{ title: task.title }}"?`}\n${gt`This cannot be undone.`}`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (confirmed) failed(await remove({ environmentId, input: { id: task.id } }));
  };

  const open = (task: ScheduledTask, beside: boolean) => {
    if (environmentId === null) return;
    if (task.threadId === null) {
      setEditor(task);
      return;
    }
    const ref = { environmentId, threadId: task.threadId };
    if (beside) openPane(ref);
    else void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };

  return (
    <SidebarInset {...workspaceAreaProps("schedules", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">{gt`Schedules`}</h1>
        <span className="text-muted-foreground text-xs tabular-nums">{list.length}</span>
        {environmentId === null ? null : (
          <NewScheduleButton environmentId={environmentId} onClick={() => setEditor(null)} />
        )}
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
              onOpen={(beside) => open(task, beside)}
              onRun={() => void run(task)}
              onDeliveries={() => setDeliveries(task)}
              onEdit={() => setEditor(task)}
              onDelete={() => void erase(task)}
              onToggle={(enabled) =>
                environmentId === null
                  ? undefined
                  : void toggle({ environmentId, input: { id: task.id, enabled } }).then(failed)
              }
            />
          ))}
        </div>
      </div>
      {environmentId !== null && editor !== undefined ? (
        // The editor reads the Settings scope for its environment and project pickers.
        <SettingsScopeProvider search={{}} onChange={() => {}}>
          <ScheduledTaskEditorDialog
            key={editor?.id ?? "new"}
            initialEnvironmentId={environmentId}
            task={editor}
            onClose={closeEditor}
          />
        </SettingsScopeProvider>
      ) : null}
      {environmentId !== null && deliveries !== null ? (
        <WebhookDeliveriesDialog
          environmentId={environmentId}
          task={deliveries}
          onClose={() => setDeliveries(null)}
        />
      ) : null}
    </SidebarInset>
  );
}

function NewScheduleButton(props: {
  readonly environmentId: EnvironmentId;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  const canCreate = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(props.environmentId),
  );
  return (
    <Button
      size="xs"
      variant="ghost-muted"
      className="ml-auto"
      disabled={!canCreate}
      onClick={props.onClick}
    >
      <PlusIcon className="size-3" />
      {gt`New schedule`}
    </Button>
  );
}

function TaskRow(props: {
  readonly task: ScheduledTask;
  readonly report: HeliosJobReport | null;
  readonly environmentId: EnvironmentId | null;
  readonly schedule: string;
  readonly running: boolean;
  readonly onOpen: (beside: boolean) => void;
  readonly onRun: () => void;
  readonly onDeliveries: () => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
  readonly onToggle: (enabled: boolean) => void;
}) {
  const gt = useGT();
  const { task } = props;
  // Looked up by id: the thread list hides scheduled jobs' threads, this row should not.
  const thread = useThreadShell(
    props.environmentId === null || task.threadId === null
      ? null
      : { environmentId: props.environmentId, threadId: task.threadId },
  );
  const canOperate = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(props.environmentId),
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
      {...rowLinkProps(task.title, props.onOpen)}
      className={cn(
        "group/row flex h-9 items-center gap-2.5 pr-2 pl-3 text-sm",
        ROW_LINK_CLASS,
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
      {task.schedule.type === "webhook" ? (
        <IconAction
          label={gt`Deliveries`}
          tooltip={gt`See the webhook deliveries`}
          onClick={props.onDeliveries}
        >
          <InboxIcon />
        </IconAction>
      ) : (
        <IconAction
          label={gt`Run now`}
          tooltip={gt`Run now, outside its schedule`}
          disabled={!canOperate || props.running || thread?.runtime?.status === "running"}
          onClick={props.onRun}
        >
          <PlayIcon />
        </IconAction>
      )}
      <IconAction
        label={gt`Edit`}
        tooltip={gt`Edit its prompt, schedule and thread`}
        disabled={!canOperate}
        onClick={props.onEdit}
      >
        <PencilIcon />
      </IconAction>
      <IconAction
        label={gt`Delete`}
        tooltip={gt`Delete this schedule`}
        destructive
        disabled={!canOperate}
        onClick={props.onDelete}
      >
        <Trash2Icon />
      </IconAction>
      <SharedTooltipTrigger
        label={task.enabled ? gt`On: runs on its schedule` : gt`Off: does not run`}
        render={
          <span data-row-control className="flex">
            <Switch
              aria-label={gt`Enabled`}
              checked={task.enabled}
              disabled={!canOperate}
              onCheckedChange={props.onToggle}
            />
          </span>
        }
      />
    </div>
  );
}
