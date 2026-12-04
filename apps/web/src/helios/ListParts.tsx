import type { HeliosInboxItem, HeliosInboxState, HeliosRisk } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ClockIcon,
  CornerDownLeftIcon,
  MessageSquarePlusIcon,
  MessageSquareReplyIcon,
  XIcon,
} from "lucide-react";
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import { afterDoubleClickWindow, cancelPendingClick } from "./doubleClick";
import { SourceIcon, sourceLabel } from "./SourceIcon";
import { timeAgo } from "./state";
import type { InboxAnswer } from "./useInboxActions";

// Controls inside a row (reply box, action buttons, links) keep their own clicks and keys.
const fromControl = (target: EventTarget) =>
  target instanceof Element &&
  target.closest("button, a, input, textarea, [data-row-control]") !== null;

/**
 * Makes a whole list row open its target on click or Enter. With `onRename`, a double-click or
 * F2 renames instead, so a single click opens only once no second click follows.
 */
const withModifier = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }) =>
  navigator.platform.startsWith("Mac") ? event.metaKey : event.ctrlKey;

/** A row that opens on click or Enter; with Cmd (Ctrl off macOS) it opens beside, in a pane. */
export const rowLinkProps = (
  label: string,
  onOpen: (beside: boolean) => void,
  onRename?: () => void,
) => ({
  role: "link",
  tabIndex: 0,
  "aria-label": label,
  onMouseDown: (event: MouseEvent) => {
    // Keeps a double-click from selecting a word of the row.
    if (onRename !== undefined && event.detail > 1 && !fromControl(event.target)) {
      event.preventDefault();
    }
  },
  onClick: (event: MouseEvent) => {
    if (fromControl(event.target)) return;
    cancelPendingClick();
    if (withModifier(event)) {
      onOpen(true);
      return;
    }
    if (onRename !== undefined && event.detail > 1) {
      onRename();
      return;
    }
    if (window.getSelection()?.toString()) return;
    if (onRename === undefined) onOpen(false);
    else afterDoubleClickWindow(event.detail, () => onOpen(false));
  },
  onKeyDown: (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter") onOpen(withModifier(event));
    else if (event.key === "F2" && onRename !== undefined) {
      event.preventDefault();
      onRename();
    }
  },
});

/** An icon-only button: its label names it for screen readers, its tooltip says what it does. */
export function IconAction(props: {
  readonly label: string;
  readonly tooltip: string;
  readonly onClick?: () => void;
  readonly href?: string;
  readonly destructive?: boolean;
  readonly disabled?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      label={props.tooltip}
      render={
        <Button
          size="icon-sm"
          variant={props.destructive ? "ghost-destructive" : "ghost-muted"}
          aria-label={props.label}
          disabled={props.disabled}
          onClick={props.onClick}
          {...(props.href === undefined
            ? {}
            : { render: <a href={props.href} target="_blank" rel="noreferrer" /> })}
        />
      }
    >
      {props.children}
    </SharedTooltipTrigger>
  );
}

export const ROW_LINK_CLASS =
  "cursor-pointer bg-background outline-none hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

export function Notice({ children, tone }: { children: ReactNode; tone?: "error" }) {
  return (
    <div
      className={cn(
        "rounded-lg border px-3 py-2 text-sm",
        tone === "error"
          ? "border-destructive/32 bg-destructive/4 text-destructive-foreground"
          : "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      {children}
    </div>
  );
}

export function Section(props: {
  readonly title: ReactNode;
  readonly count: number;
  readonly muted?: boolean;
  /** Shown instead of hiding the section when it has nothing. */
  readonly empty?: ReactNode;
  readonly children: ReactNode;
}) {
  if (props.count === 0 && props.empty === undefined) return null;
  return (
    <section className={cn("flex flex-col gap-1", props.muted && "opacity-70")}>
      <h2 className="flex items-center gap-2 px-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
        {props.title}
        <span className="tabular-nums">{props.count}</span>
      </h2>
      {props.count === 0 ? (
        <p className="px-1 text-muted-foreground text-xs">{props.empty}</p>
      ) : (
        <div className="flex flex-col divide-y divide-border rounded-lg border">
          {props.children}
        </div>
      )}
    </section>
  );
}

const RISK_STYLE: Record<HeliosRisk, string> = {
  low: "bg-success/12 text-success-foreground",
  medium: "bg-warning/16 text-warning-foreground",
  high: "bg-destructive/12 text-destructive-foreground",
};

/** Green, yellow or red: how much a careless Go could hurt. */
export function RiskBadge({ risk }: { readonly risk: HeliosRisk }) {
  const gt = useGT();
  const label =
    risk === "low"
      ? gt("Safe to go")
      : risk === "medium"
        ? gt("Skim first")
        : gt("Review carefully");
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 font-medium text-2xs leading-5",
        RISK_STYLE[risk],
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

/** Go; on a red decision the first click only arms it, so a careful read comes first. */
export function GoButton(props: {
  readonly risk: HeliosRisk | null | undefined;
  readonly onGo: () => Promise<unknown>;
  readonly size?: "sm" | "default";
}) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const go = async () => {
    if (props.risk === "high" && !armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    setBusy(true);
    await props.onGo();
    setBusy(false);
  };
  return (
    <SharedTooltipTrigger
      label={
        armed
          ? gt("Risky: click again to go ahead")
          : props.risk === "high"
            ? gt("Go: do the suggested step. Risky, so it asks twice")
            : gt("Go: do the suggested step")
      }
      render={
        <Button
          size={props.size ?? "sm"}
          variant={armed ? "destructive-outline" : props.size === "default" ? "default" : "outline"}
          disabled={busy}
          onBlur={() => setArmed(false)}
          onClick={() => void go()}
        />
      }
    >
      {armed ? gt("Confirm Go") : gt("Go", { $context: "button: do the suggested step" })}
    </SharedTooltipTrigger>
  );
}

export const itemMeta = (item: HeliosInboxItem, urgent: string) =>
  [item.tier === 0 ? urgent : null, sourceLabel(item.source), item.who, timeAgo(item.at)]
    .filter(Boolean)
    .join(" · ");

export function ReplyBox(props: {
  readonly onSend: (text: string) => Promise<boolean>;
  readonly onClose: () => void;
  readonly placeholder?: string;
  /** The check-in sends even with nothing typed. */
  readonly allowEmpty?: boolean;
}) {
  const gt = useGT();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const blocked = sending || (!props.allowEmpty && text.trim() === "");
  const send = async () => {
    if (blocked) return;
    setSending(true);
    const sent = await props.onSend(text.trim());
    setSending(false);
    if (sent) props.onClose();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void send();
    } else if (event.key === "Escape") {
      props.onClose();
    }
  };
  return (
    <div className="mt-2 flex items-center gap-2">
      <Input
        size="sm"
        autoFocus
        value={text}
        disabled={sending}
        placeholder={props.placeholder ?? gt("Reply, or tell it what to do")}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <Button size="sm" disabled={blocked} onClick={() => void send()}>
        <CornerDownLeftIcon />
        {gt("Send")}
      </Button>
    </div>
  );
}

/** One inbox item. Go, Reply and Start a thread go to the orchestrator, which routes them. */
export function InboxItemRow(props: {
  readonly item: HeliosInboxItem;
  readonly onState: (item: HeliosInboxItem, state: HeliosInboxState) => void;
  readonly onAnswer: (item: HeliosInboxItem, answer: InboxAnswer) => Promise<boolean>;
  /** Clicking the row opens where the item came from, if it has anywhere to go. */
  readonly onOpen: (item: HeliosInboxItem) => void;
}) {
  const gt = useGT();
  const [replying, setReplying] = useState(false);
  const [starting, setStarting] = useState(false);
  const { item } = props;
  const startThread = async () => {
    setStarting(true);
    await props.onAnswer(item, { thread: true });
    setStarting(false);
  };
  const hasOrigin = item.threadId !== null || item.source === "claude" || item.url !== null;
  const openRow = hasOrigin ? () => props.onOpen(item) : null;
  return (
    <div
      {...(openRow === null ? {} : rowLinkProps(item.title, openRow))}
      className={cn(
        "flex items-start gap-3 bg-background py-2.5 pr-3 pl-5",
        openRow !== null && ROW_LINK_CLASS,
      )}
    >
      <SourceIcon source={item.source} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-sm">{item.title}</span>
          {item.risk == null ? null : <RiskBadge risk={item.risk} />}
        </div>
        <div
          className={cn(
            "mt-0.5 truncate text-xs",
            item.tier === 0 ? "text-destructive-foreground" : "text-muted-foreground",
          )}
        >
          {itemMeta(item, gt("Urgent"))}
        </div>
        {item.quote === null ? null : (
          <p className="mt-1 line-clamp-2 text-muted-foreground text-xs italic">{item.quote}</p>
        )}
        {replying ? (
          <div data-row-control className="cursor-auto">
            <ReplyBox
              onSend={(text) => props.onAnswer(item, { text })}
              onClose={() => setReplying(false)}
            />
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <GoButton risk={item.risk} onGo={() => props.onAnswer(item, { go: true })} />
        <IconAction
          label={gt("Reply")}
          tooltip={gt("Reply: tell Helios what to do with this")}
          onClick={() => setReplying((value) => !value)}
        >
          <MessageSquareReplyIcon />
        </IconAction>
        {item.source === "claude" ? null : (
          <IconAction
            label={gt("Start a thread")}
            tooltip={gt("Start a thread to work on this")}
            disabled={starting}
            onClick={() => void startThread()}
          >
            <MessageSquarePlusIcon />
          </IconAction>
        )}
        {item.state === "later" ? null : (
          <IconAction
            label={gt("Later")}
            tooltip={gt("Later: hide until tomorrow morning")}
            onClick={() => props.onState(item, "later")}
          >
            <ClockIcon />
          </IconAction>
        )}
        <IconAction
          label={gt("Done")}
          tooltip={gt("Done: you handled it")}
          onClick={() => props.onState(item, "done")}
        >
          <CheckIcon />
        </IconAction>
        <IconAction
          label={gt("Dismiss")}
          tooltip={gt("Dismiss: nothing for you to do")}
          destructive
          onClick={() => props.onState(item, "dismissed")}
        >
          <XIcon />
        </IconAction>
      </div>
    </div>
  );
}
