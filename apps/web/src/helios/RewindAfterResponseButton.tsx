import { T, useGT } from "gt-react";
import { Undo2Icon } from "lucide-react";
import { use } from "react";

import { TimelineRowActivityCtx, TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import type { RewindAfter } from "./rewindAfterResponse";

export function RewindAfterResponseButton({ target }: { readonly target: RewindAfter }) {
  const ctx = use(TimelineRowCtx);
  const activity = use(TimelineRowActivityCtx);
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={activity.isRevertingCheckpoint || activity.isWorking}
          onClick={() =>
            ctx.onRevertToTurnCount(target.turnCount, target.messageId, { keepComposer: true })
          }
          aria-label={gt`Rewind to here`}
        />
      }
      label={<T>Rewind to here: remove every message after this response</T>}
    >
      <Undo2Icon className="size-3" />
    </SharedTooltipTrigger>
  );
}
