import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react";

import { toastManager } from "~/components/ui/toast";
import { useAtomCommand } from "~/state/use-atom-command";
import { heliosThreadMove } from "./state";

/** Lists a thread under another project; it keeps its folder, branch and conversation. */
export function useMoveThread() {
  const gt = useGT();
  const move = useAtomCommand(heliosThreadMove, { reportFailure: false });
  return async (thread: EnvironmentThreadShell, project: EnvironmentProject) => {
    const result = await move({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, projectId: project.id },
    });
    if (result._tag === "Success") {
      toastManager.add({
        type: "success",
        title: gt`Moved to ${{ project: project.title }}`,
        description: thread.title,
      });
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Could not move the thread`,
        description:
          typeof error === "object" && error !== null && "message" in error
            ? String(error.message)
            : gt`An error occurred.`,
      });
    }
  };
}
