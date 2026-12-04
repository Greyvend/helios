import type { ScopedThreadRef } from "@t3tools/contracts";
import { use, useEffect } from "react";

import { BackgroundThreadContext } from "~/components/chat/backgroundThread";
import { takePaneRun } from "./panes";

/** Runs the command a pane's Run handed over, once the main view shows that thread. */
export function usePaneRunHandoff(
  threadRef: ScopedThreadRef | null,
  run: (command: string) => void,
) {
  const background = use(BackgroundThreadContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drains a module-level queue a pane fills just before it navigates here
  useEffect(() => {
    if (background || threadRef === null) return;
    const command = takePaneRun(threadRef);
    if (command !== undefined) run(command);
  }, [background, threadRef, run]);
}
