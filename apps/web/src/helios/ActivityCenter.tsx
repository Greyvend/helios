import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  BellIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  MessageCircleQuestionIcon,
  RefreshCwIcon,
  ShieldQuestionIcon,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "~/components/ui/sidebar";
import { cn } from "~/lib/utils";
import {
  type Activity,
  type ActivityKind,
  activityStore,
  clearActivity,
  markActivityRead,
} from "./activity";
import { timeAgo } from "./state";

function KindIcon({ kind }: { readonly kind: ActivityKind }) {
  const className = "mt-0.5 size-4 shrink-0";
  switch (kind) {
    case "completed":
      return <CircleCheckIcon aria-hidden className={cn(className, "text-success-foreground")} />;
    case "approval":
      return (
        <ShieldQuestionIcon aria-hidden className={cn(className, "text-warning-foreground")} />
      );
    case "input":
      return (
        <MessageCircleQuestionIcon aria-hidden className={cn(className, "text-info-foreground")} />
      );
    case "rebuilt":
      return <RefreshCwIcon aria-hidden className={cn(className, "text-success-foreground")} />;
    default:
      return (
        <CircleAlertIcon aria-hidden className={cn(className, "text-destructive-foreground")} />
      );
  }
}

/** The bell in the sidebar footer: every notification, including the toasts already closed. */
export function ActivityCenter() {
  const gt = useGT();
  const navigate = useNavigate();
  const entries = useSyncExternalStore(activityStore.subscribe, activityStore.snapshot);
  const [open, setOpen] = useState(false);
  const unread = entries.filter((entry) => !entry.read).length;
  const label =
    unread === 0 ? gt("Activity") : gt("Activity: {count} unread", { count: String(unread) });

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
    <SidebarMenuItem className="shrink-0">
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
            <PopoverTrigger
              render={<SidebarMenuButton aria-label={label} size="icon" className="relative" />}
            />
          }
        >
          <BellIcon />
          {unread > 0 ? (
            <span
              aria-hidden
              className="absolute top-1 right-1 size-2 rounded-full bg-destructive-foreground"
            />
          ) : null}
        </SharedTooltipTrigger>
        <PopoverPopup
          side="top"
          align="start"
          width="lg"
          padding="none"
          aria-label={gt("Activity")}
        >
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="text-sm font-medium">{gt("Activity")}</span>
            <Button
              size="xs"
              variant="ghost"
              disabled={entries.length === 0}
              onClick={() => clearActivity()}
            >
              {gt("Clear")}
            </Button>
          </div>
          {entries.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {gt(
                "Nothing yet. Thread notifications land here, and stay after their toast closes.",
              )}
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
    </SidebarMenuItem>
  );
}
