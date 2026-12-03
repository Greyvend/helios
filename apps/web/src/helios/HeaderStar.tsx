import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { StarIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { useThreadShell } from "~/state/entities";

/** The star beside a thread's title: filled when the thread is under Starred. */
export function HeaderStar({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const thread = useThreadShell(threadRef);
  const { pinThread, unpinThread } = useThreadActions();
  if (thread === null) return null;
  const starred = thread.pinnedAt !== null;
  return (
    <SharedTooltipTrigger
      label={starred ? gt("Unstar") : gt("Star: keep it under Starred")}
      render={
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={starred ? gt("Unstar") : gt("Star")}
          aria-pressed={starred}
          onClick={() => void (starred ? unpinThread(threadRef) : pinThread(threadRef))}
          className="shrink-0"
        />
      }
    >
      <StarIcon className={cn(starred && "fill-warning text-warning-foreground")} />
    </SharedTooltipTrigger>
  );
}
