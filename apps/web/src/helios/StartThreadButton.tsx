import type { ScopedThreadRef } from "@t3tools/contracts";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import { useGT } from "gt-react";
import { MessageSquarePlusIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useThreadShell } from "~/state/entities";

/** The opening line of a thread started from another: a link the agent can read it through. */
const startedFromPrompt = (ref: ScopedThreadRef, title: string) =>
  `From ${formatThreadLink(ref, title)}:\n\n`;

/** Starts a new thread in this thread's project, its composer opening with a link back here. */
export function StartThreadButton({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const thread = useThreadShell(threadRef);
  const newThread = useNewThreadHandler();
  if (thread === null) return null;
  return (
    <SharedTooltipTrigger
      label={gt("Start a thread from here: a new thread that links back to this one")}
      render={
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt("Start a thread from here")}
          onClick={() =>
            void newThread(
              { environmentId: threadRef.environmentId, projectId: thread.projectId },
              { prompt: startedFromPrompt(threadRef, thread.title) },
            )
          }
          className="shrink-0"
        />
      }
    >
      <MessageSquarePlusIcon />
    </SharedTooltipTrigger>
  );
}
