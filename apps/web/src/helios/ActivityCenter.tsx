import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BellIcon, RefreshCwIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import {
  type Activity,
  type ActivityKind,
  activityStore,
  clearActivity,
  markActivityRead,
} from "./activity";
import { timeAgo } from "./state";
import { StatusGlyph } from "./StatusIcon";

/** The same status circles as Threads rows and tabs. */
function KindIcon({ kind }: { readonly kind: ActivityKind }) {
  if (kind === "rebuilt") {
    return <RefreshCwIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-helios-done" />;
  }
  const status =
    kind === "completed"
      ? "done"
      : kind === "approval"
        ? "approval"
        : kind === "input"
          ? "input"
          : "failed";
  return <StatusGlyph status={status} className="mt-0.5" />;
}

export function ActivityCenter() {
  const gt = useGT();
  const navigate = useNavigate();
  const entries = useSyncExternalStore(activityStore.subscribe, activityStore.snapshot);
  const [open, setOpen] = useState(false);
  const unread = entries.filter((entry) => !entry.read).length;
  const label = unread === 0 ? gt`Activity` : gt`Activity: ${{ count: String(unread) }} unread`;

  const openEntry = (entry: Activity) => {
    markActivityRead(entry.id);
    setOpen(false);
    if (entry.environmentId === undefined || entry.threadId === undefined) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: entry.environmentId, threadId: entry.threadId },
    });
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && unread > 0) markActivityRead();
      }}
    >
      <SharedTooltipTrigger
        label={label}
        render={
          <PopoverTrigger render={<Button aria-label={label} size="icon-xs" variant="ghost" />} />
        }
      >
        <BellIcon />
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute top-[4px] right-[5px] size-[5px] rounded-full bg-destructive-foreground ring-1 ring-background"
          />
        ) : null}
      </SharedTooltipTrigger>
      <PopoverPopup side="bottom" align="end" width="lg" padding="none" aria-label={gt`Activity`}>
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-medium">{gt`Activity`}</span>
          <Button
            size="xs"
            variant="ghost"
            disabled={entries.length === 0}
            onClick={() => clearActivity()}
          >
            {gt`Clear`}
          </Button>
        </div>
        {entries.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {gt`Nothing yet. Thread notifications land here, and stay after their toast closes.`}
          </p>
        ) : (
          <ul className="max-h-[min(60vh,28rem)] overflow-y-auto py-1">
            {entries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => openEntry(entry)}
                  className={cn(
                    "flex w-full gap-2 px-3 py-2 text-left hover:bg-accent",
                    entry.read && "opacity-70",
                  )}
                >
                  <KindIcon kind={entry.kind} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-sm", !entry.read && "font-medium")}>
                        {entry.title}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {timeAgo(new Date(entry.at).toISOString())}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {entry.detail}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverPopup>
    </Popover>
  );
}
