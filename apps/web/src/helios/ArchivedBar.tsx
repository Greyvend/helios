import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ArchiveIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState } from "react";

import { ReadOnlyComposerBar, ReadOnlyComposerLead } from "~/components/chat/ReadOnlyComposerBar";
import { Button } from "~/components/ui/button";
import { useThreadActions } from "~/hooks/useThreadActions";
import { isArchived } from "./settled";

/** An archived thread takes no messages until it is unarchived; this bar stands in for its composer. */
export function ArchivedBar(props: { readonly thread: EnvironmentThreadShell }) {
  const gt = useGT();
  const actions = useThreadActions();
  const [busy, setBusy] = useState(false);
  return (
    <ReadOnlyComposerBar
      actions={
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void actions
              .unarchiveThread(scopeThreadRef(props.thread.environmentId, props.thread.id))
              .finally(() => setBusy(false));
          }}
        >
          {gt("Unarchive")}
        </Button>
      }
    >
      <ReadOnlyComposerLead>
        <ArchiveIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{gt("This thread is archived.")}</span>
      </ReadOnlyComposerLead>
    </ReadOnlyComposerBar>
  );
}

/**
 * The thread to show `ArchivedBar` for, or null when its composer stays. Side chats belong to
 * their parent and stay writable.
 */
export const archivedThread = (thread: EnvironmentThreadShell | null) =>
  thread !== null && thread.lineage.sideChat !== true && isArchived(thread) ? thread : null;
