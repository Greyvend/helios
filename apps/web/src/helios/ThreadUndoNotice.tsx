import { useAtomValue } from "@effect/atom-react";
import { useMessages } from "gt-react";
import { Undo2Icon } from "lucide-react";
import { createPortal } from "react-dom";

import {
  threadUndoLabel,
  threadUndoNoticeSummary,
  undoLatestThreadAction,
  useThreadUndoNotice,
} from "~/hooks/showThreadUndoNotice";
import { Button } from "~/components/ui/button";
import { primaryServerKeybindingsAtom } from "~/state/server";

/**
 * While a thread action can still be undone, a card at the bottom right says what happened and
 * offers the undo, like the pinned-tab notice. The hook announces it to screen readers.
 */
export function ThreadUndoNotice() {
  const notice = useThreadUndoNotice((state) => state.notice);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const m = useMessages();
  if (notice === null) return null;
  return createPortal(
    <div className="fixed right-4 bottom-4 z-100 flex items-center gap-2.5 rounded-xl border bg-popover py-2 pr-2 pl-3 text-popover-foreground text-sm shadow-xl shadow-black/25 transition-[opacity,translate] duration-200 ease-out starting:translate-y-2 starting:opacity-0">
      <Undo2Icon aria-hidden className="size-4 text-muted-foreground" />
      <span>{threadUndoNoticeSummary(notice)}</span>
      <Button size="compact" variant="ghost" onClick={undoLatestThreadAction}>
        {threadUndoLabel(keybindings, m)}
      </Button>
    </div>,
    document.body,
  );
}
