import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { HELIOS_HOME_JOBS, type ModelSelection } from "@t3tools/contracts";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { SunIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { newMessageId, newThreadId } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerProvidersAtom, serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { heliosDispatch, newCommandId, ORCHESTRATOR_TAG, pickOrchestrator } from "./state";

const KICKOFF = [
  "You are Helios Home, an environment-wide conversation spanning all projects.",
  "Use project and thread tools to see what is happening. Use allProjects when listing threads across the environment. Route project work to its own project and use explicit project IDs for project operations.",
  "Report what is in flight, what is blocked, and what needs Serge's decision.",
].join("\n\n");

export function OrchestratorPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const threads = useQuietThreadShells();
  const providers = useAtomValue(primaryServerProvidersAtom);
  const openScratch = useAtomCommand(projectEnvironment.openScratch, { reportFailure: false });
  const createThread = useOrchestrationCommand(threadEnvironment.create, { reportFailure: false });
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existing = pickOrchestrator(
    threads.filter((thread) => thread.environmentId === environmentId),
  );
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

  const available = providers.filter(
    (provider) =>
      provider.enabled &&
      provider.status === "ready" &&
      provider.auth.status !== "unauthenticated" &&
      provider.models.length > 0,
  );
  const provider =
    available.find((candidate) => candidate.driver.toLowerCase().includes("claude")) ??
    available[0];
  const model =
    provider?.models.find((candidate) => candidate.isDefault === true) ?? provider?.models[0];
  const modelSelection: ModelSelection | null =
    provider === undefined || model === undefined
      ? null
      : { instanceId: provider.instanceId, model: model.slug };

  const start = async () => {
    if (environmentId === null || modelSelection === null) return;
    setBusy(true);
    setError(null);
    const scratch = await openScratch({ environmentId, input: {} });
    if (scratch._tag === "Failure") {
      setBusy(false);
      setError(String(squashAtomCommandFailure(scratch)));
      return;
    }
    const projectId = scratch.value.id;
    const threadId = newThreadId();
    const created = await createThread({
      environmentId,
      input: {
        threadId,
        projectId,
        title: gt("Orchestrator"),
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        createdAt: new Date().toISOString(),
      },
    });
    if (created._tag === "Failure") {
      setBusy(false);
      setError(String(squashAtomCommandFailure(created)));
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
    for (const job of HELIOS_HOME_JOBS) {
      if (existingTitles.has(job.title)) continue;
      await upsertTask({
        environmentId,
        input: {
          title: job.title,
          prompt: job.prompt,
          enabled: true,
          schedule: { type: "interval", everyMs: job.everyMinutes * 60_000 },
          projectId,
          threadMode: "fresh_session",
          workspaceStrategy: { type: "root" },
          modelSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
        },
      });
    }
    await startTurn({
      environmentId,
      input: {
        threadId,
        message: { messageId: newMessageId(), role: "user", text: KICKOFF, attachments: [] },
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        createdAt: new Date().toISOString(),
      },
    });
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
                "One chat for all your projects. It reads your inbox, coordinates work in project threads, and tells you what needs your attention.",
              )}
            </p>
          </div>
          {modelSelection === null ? (
            <p className="text-warning-foreground text-sm">
              {gt("No provider is ready on this machine.")}
            </p>
          ) : null}
          {error === null ? null : <p className="text-destructive-foreground text-sm">{error}</p>}
          <Button
            disabled={
              busy || environmentId === null || modelSelection === null || tasks.data === undefined
            }
            onClick={() => void start()}
          >
            {busy ? gt("Starting…") : gt("Start orchestrator")}
          </Button>
        </div>
      </div>
    </SidebarInset>
  );
}
