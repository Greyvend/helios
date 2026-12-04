import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArchiveIcon, StarIcon } from "lucide-react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { useThreadShell } from "~/state/entities";
import { isArchived, unarchive } from "./archived";

/** An icon beside the thread title: no border or fill, only the icon brightening on hover or focus. */
export const headerIconClass =
  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground [&_svg]:size-4";

/**
 * The star beside a thread's title, filled when the thread is under Starred; an archived thread
 * also shows the archive mark, which unarchives it.
 */
export function HeaderStar({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const thread = useThreadShell(threadRef);
  const actions = useThreadActions();
  const { pinThread, unpinThread } = actions;
  if (thread === null) return null;
  const starred = thread.pinnedAt !== null;
  return (
    <>
      {isArchived(thread) ? (
        <SharedTooltipTrigger
          label={gt("Archived: click to unarchive")}
          render={
            <button
              type="button"
              aria-label={gt("Unarchive")}
              onClick={() => void unarchive(actions, thread)}
              className={headerIconClass}
            />
          }
        >
          <ArchiveIcon />
        </SharedTooltipTrigger>
      ) : null}
      <SharedTooltipTrigger
        label={starred ? gt("Unstar") : gt("Star: keep it under Starred")}
        render={
          <button
            type="button"
            aria-label={starred ? gt("Unstar") : gt("Star")}
            aria-pressed={starred}
            onClick={() => void (starred ? unpinThread(threadRef) : pinThread(threadRef))}
            className={headerIconClass}
          />
        }
      >
        <StarIcon className={cn(starred && "fill-warning text-warning-foreground")} />
      </SharedTooltipTrigger>
    </>
  );
}
