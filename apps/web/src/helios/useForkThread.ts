import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { toastManager } from "~/components/ui/toast";
import { newThreadId } from "~/lib/utils";
import { waitForThreadShell } from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";

/** A thread can fork from its latest response once that run has ended. */
export const canForkThread = (thread: EnvironmentThreadShell | undefined) =>
  thread?.latestRun != null && thread.latestRun.completedAt !== null;

/** Forks a thread from its latest response, as Fork under that response does, and opens the fork. */
export function useForkThread() {
  const gt = useGT();
  const navigate = useNavigate();
  const forkFromRun = useAtomCommand(threadEnvironment.forkFromRun, { reportFailure: false });
  return async (thread: EnvironmentThreadShell) => {
    const runId = thread.latestRun?.runId;
    if (runId === undefined) return;
    const targetThreadId = newThreadId();
    const result = await forkFromRun({
      environmentId: thread.environmentId,
      input: {
        sourceThreadId: thread.id,
        targetThreadId,
        runId,
        title: gt`${thread.title} fork`,
      },
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: gt`Failed to fork the thread`,
          description: error instanceof Error ? error.message : gt`An error occurred.`,
        });
      }
      return;
    }
    const target = scopeThreadRef(thread.environmentId, targetThreadId);
    if (await waitForThreadShell(target)) {
      await navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(target) });
    }
  };
}
