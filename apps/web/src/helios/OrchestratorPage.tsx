import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ModelSelection } from "@t3tools/contracts";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { SunIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { SidebarInset } from "~/components/ui/sidebar";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { newMessageId, newThreadId } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerProvidersAtom, serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { INBOX_SCAN_TASK_TITLE } from "./InboxPage";
import { heliosDispatch, newCommandId, ORCHESTRATOR_TAG, pickOrchestrator } from "./state";

/** Sent once, when the orchestrator thread is created. Its standing rules live in CLAUDE.md. */
/** The jobs Helios runs for the orchestrator; their recipes live in the project's CLAUDE.md. */
const HELIOS_SCHEDULES = [
  {
    title: INBOX_SCAN_TASK_TITLE,
    prompt: "Run the Helios inbox scan in CLAUDE.md.",
    everyMinutes: 5,
    model: "sonnet",
  },
  {
    // oxlint-disable-next-line t3code/no-untranslated-copy -- schedule title the orchestrator matches by name
    title: "Helios autopilot",
    prompt: "Run the Helios autopilot in CLAUDE.md.",
    everyMinutes: 60,
    model: null,
  },
] as const;

const KICKOFF = [
  "You are the Helios orchestrator for this workspace. Read CLAUDE.md in this folder first; it holds your rules.",
  "Then: check `list_scheduled_tasks` and create any of the Helios schedules CLAUDE.md lists that are missing.",
  "Finish with a short breakdown of what is in flight and what waits on me.",
].join("\n\n");

export function OrchestratorPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const threads = useQuietThreadShells();
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const providers = useAtomValue(primaryServerProvidersAtom);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: true });
  const dispatch = useAtomCommand(heliosDispatch, { label: "helios orchestrator setup" });
  const upsertTask = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    label: "helios schedule setup",
  });
  const tasks = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const [projectId, setProjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existing = pickOrchestrator(threads);
  if (existing !== null) {
    return (
      <Navigate
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams({
          environmentId: existing.environmentId,
          threadId: existing.id,
        })}
        replace
      />
    );
  }

  const fallbackProject =
    projects.find((project) => /\/work-os\/helios\/?$/.test(project.workspaceRoot)) ??
    projects.find((project) => /\/work-os\/?$/.test(project.workspaceRoot)) ??
    projects[0] ??
    null;
  const project = projects.find((candidate) => candidate.id === projectId) ?? fallbackProject;
  const claude = providers.find(
    (provider) => provider.enabled && provider.driver.toLowerCase().includes("claude"),
  );
  const model =
    claude?.models.find((candidate) => candidate.isDefault === true) ??
    claude?.models.find((candidate) => candidate.slug.includes("opus")) ??
    claude?.models[0];
  const modelSelection: ModelSelection | null =
    project?.defaultModelSelection ??
    (claude === undefined || model === undefined
      ? null
      : { instanceId: claude.instanceId, model: model.slug });

  const start = async () => {
    if (environmentId === null || project === null || modelSelection === null) return;
    setBusy(true);
    setError(null);
    const threadId = newThreadId();
    const createdAt = new Date().toISOString();
    const title = "Orchestrator";
    const result = await startTurn({
      environmentId,
      input: {
        threadId,
        message: { messageId: newMessageId(), role: "user", text: KICKOFF, attachments: [] },
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        bootstrap: {
          createThread: {
            projectId: project.id,
            title,
            modelSelection,
            runtimeMode: "full-access",
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });
    if (result._tag === "Failure") {
      setBusy(false);
      setError(String(squashAtomCommandFailure(result)));
      return;
    }
    await dispatch({
      environmentId,
      input: {
        type: "thread.tag.set",
        commandId: newCommandId(),
        threadId,
        tag: ORCHESTRATOR_TAG,
        tagged: true,
      },
    });
    await dispatch({
      environmentId,
      input: { type: "thread.pin", commandId: newCommandId(), threadId },
    });
    const existingTitles = new Set(tasks.data?.tasks.map((task) => task.title) ?? []);
    for (const job of HELIOS_SCHEDULES) {
      if (existingTitles.has(job.title)) continue;
      const jobModel =
        job.model === null
          ? undefined
          : claude?.models.find((candidate) => candidate.slug.includes(job.model));
      await upsertTask({
        environmentId,
        input: {
          title: job.title,
          prompt: job.prompt,
          enabled: true,
          schedule: { type: "interval", everyMs: job.everyMinutes * 60_000 },
          projectId: project.id,
          threadMode: "fresh_session",
          workspaceStrategy: { type: "root" },
          modelSelection:
            claude === undefined || jobModel === undefined
              ? modelSelection
              : { instanceId: claude.instanceId, model: jobModel.slug },
          runtimeMode: "full-access",
          interactionMode: "default",
        },
      });
    }
    setBusy(false);
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({ environmentId, threadId }),
    });
  };

  return (
    <SidebarInset
      {...workspaceAreaProps("orchestrator", 1)}
      className="h-dvh min-h-0 overflow-hidden"
    >
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">{gt("Orchestrator")}</h1>
      </WorkspacePageHeader>
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="flex w-full max-w-md flex-col gap-4 rounded-xl border bg-card p-6">
          <SunIcon className="size-8 text-info-foreground" />
          <div>
            <h2 className="font-medium text-lg">{gt("Start the orchestrator")}</h2>
            <p className="mt-1 text-muted-foreground text-sm">
              {gt(
                "One chat that reads your inbox, starts and steers the other threads, and tells you what needs you. Its rules come from CLAUDE.md in the project you pick. Starting it also schedules the inbox scan (every 5 minutes) and autopilot (hourly).",
              )}
            </p>
          </div>
          {projects.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {gt("Add a project first, for example ~/work-os.")}
            </p>
          ) : (
            <Select
              value={project?.id ?? null}
              onValueChange={(value) => setProjectId(typeof value === "string" ? value : null)}
            >
              <SelectTrigger aria-label={gt("Project")}>
                <SelectValue>{project?.title ?? gt("Pick a project")}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {projects.map((candidate) => (
                  <SelectItem key={candidate.id} value={candidate.id}>
                    {candidate.title}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          )}
          {modelSelection === null ? (
            <p className="text-warning-foreground text-sm">
              {gt("No Claude provider is ready on this machine.")}
            </p>
          ) : null}
          {error === null ? null : <p className="text-destructive-foreground text-sm">{error}</p>}
          <Button
            disabled={busy || project === null || modelSelection === null}
            onClick={() => void start()}
          >
            {busy ? gt("Starting…") : gt("Start orchestrator")}
          </Button>
        </div>
      </div>
    </SidebarInset>
  );
}
