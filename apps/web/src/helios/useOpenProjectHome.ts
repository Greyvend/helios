import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { HELIOS_PROJECT_HOME_TAG } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { toastManager } from "~/components/ui/toast";
import { newThreadId } from "~/lib/utils";
import { readThreadShells, waitForThreadShell } from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useStartModelSelection } from "./startModel";
import { heliosDispatch, newCommandId, pickProjectHome } from "./state";

/** Opens a project's main chat, and starts one, tagged, the first time. */
export function useOpenProjectHome() {
  const gt = useGT();
  const navigate = useNavigate();
  const modelSelection = useStartModelSelection();
  const createThread = useOrchestrationCommand(threadEnvironment.create, { reportFailure: true });
  const dispatch = useAtomCommand(heliosDispatch, { label: "helios project main chat" });
  return async (project: EnvironmentProject) => {
    const home = pickProjectHome(
      readThreadShells().filter((thread) => thread.environmentId === project.environmentId),
      project.id,
    );
    const target = scopeThreadRef(project.environmentId, home?.id ?? newThreadId());
    const go = () =>
      navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(target) });
    if (home !== null) return go();
    if (modelSelection === null) {
      toastManager.add({ type: "warning", title: gt`No provider is ready on this machine.` });
      return;
    }
    const created = await createThread({
      environmentId: project.environmentId,
      input: {
        threadId: target.threadId,
        projectId: project.id,
        title: project.title,
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        createdAt: new Date().toISOString(),
      },
    });
    if (created._tag === "Failure") return;
    await dispatch({
      environmentId: project.environmentId,
      input: {
        type: "thread.tag.set",
        commandId: newCommandId(),
        threadId: target.threadId,
        tag: HELIOS_PROJECT_HOME_TAG,
        tagged: true,
      },
    });
    if (await waitForThreadShell(target)) await go();
  };
}
