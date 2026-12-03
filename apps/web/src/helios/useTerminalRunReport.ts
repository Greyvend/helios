import type { ScopedThreadRef } from "@t3tools/contracts";

import { useAtomCommand } from "~/state/use-atom-command";
import { heliosTerminalRunWatch } from "./state";

/**
 * Run-in-terminal options that make a code-block command report back: it gets its own terminal,
 * and the server starts following it before the command is typed, so no output is missed.
 */
export function useTerminalRunReport(threadRef: ScopedThreadRef | null) {
  const watch = useAtomCommand(heliosTerminalRunWatch, { label: "helios terminal run watch" });
  return (command: string) =>
    threadRef === null
      ? {}
      : {
          preferNewTerminal: true,
          beforeWrite: (terminalId: string) =>
            watch({
              environmentId: threadRef.environmentId,
              input: { threadId: threadRef.threadId, terminalId, command },
            }),
        };
}
