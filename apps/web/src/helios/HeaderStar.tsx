import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArchiveIcon, StarIcon } from "lucide-react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { useThreadShell } from "~/state/entities";
import { isArchived } from "./settled";

export const headerIconClass =
  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-foreground/[0.07] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-3.5";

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
          label={gt`Archived: click to unarchive`}
          render={
            <button
              type="button"
              aria-label={gt`Unarchive`}
              onClick={() => void actions.unarchiveThread(threadRef)}
              className={headerIconClass}
            />
          }
        >
          <ArchiveIcon />
        </SharedTooltipTrigger>
      ) : null}
      <SharedTooltipTrigger
        label={starred ? gt`Unstar` : gt`Star: keep it under Starred`}
        render={
          <button
            type="button"
            aria-label={starred ? gt`Unstar` : gt`Star`}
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
