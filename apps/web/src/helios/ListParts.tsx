import type { HeliosInboxItem, HeliosRisk } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, CornerDownLeftIcon } from "lucide-react";
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import { afterDoubleClickWindow, cancelPendingClick } from "./doubleClick";
import { sourceLabel } from "./SourceIcon";
import { timeAgo } from "./state";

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

/** A Linear-style group: a thin band with its count that folds its rows away. */
export function Section(props: {
  readonly title: ReactNode;
  readonly count: number;
  /** Rows dimmed, as for later or settled work. */
  readonly muted?: boolean;
  /** Folded each time the view opens. */
  readonly folded?: boolean;
  /** Shown instead of hiding the section when it has nothing. */
  readonly empty?: ReactNode;
  /** Controls at the band's end. */
  readonly actions?: ReactNode;
  /** Set when the page keeps the fold state itself. */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const [ownOpen, setOwnOpen] = useState(props.folded !== true);
  const open = props.open ?? ownOpen;
  const setOpen = props.onOpenChange ?? setOwnOpen;
  if (props.count === 0 && props.empty === undefined) return null;
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  return (
    <section className="flex flex-col">
      <h2 className={SECTION_BAND_CLASS}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? gt`Fold` : gt`Unfold`}
          onClick={() => setOpen(!open)}
          className="-ms-1 grid size-4 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <Chevron className="size-3" />
        </button>
        {props.title}
        <span className="font-normal text-muted-foreground tabular-nums">{props.count}</span>
        {props.actions === undefined ? null : (
          <span className="ms-auto flex items-center gap-1">{props.actions}</span>
        )}
      </h2>
      {!open ? null : props.count === 0 ? (
        <p className="px-3 py-2 text-muted-foreground text-xs">{props.empty}</p>
      ) : (
        <div className={cn("flex flex-col", props.muted && "opacity-70")}>{props.children}</div>
      )}
    </section>
  );
}

/** A rename field without a ring: a faint fill, as Linear edits a title in place. */
export const RENAME_FIELD_CLASS = "bg-foreground/[0.06] text-foreground ring-0 focus:ring-0";

export const SECTION_BAND_CLASS =
  "group/heading flex h-8 min-w-0 items-center gap-2 border-b bg-muted/60 px-3 font-medium text-xs";

const RISK_STYLE: Record<HeliosRisk, string> = {
  low: "bg-helios-done/12 text-helios-done",
  medium: "bg-helios-needs/16 text-helios-needs",
  high: "bg-helios-failed/14 text-helios-failed",
};

/** How much a careless yes could hurt, in the Helios risk colours. */
export function RiskBadge({ risk }: { readonly risk: HeliosRisk }) {
  const gt = useGT();
  const label =
    risk === "low" ? gt`Safe to go` : risk === "medium" ? gt`Skim first` : gt`Review carefully`;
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
        placeholder={props.placeholder ?? gt`Reply, or tell it what to do`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <Button size="sm" disabled={blocked} onClick={() => void send()}>
        <CornerDownLeftIcon />
        {gt`Send`}
      </Button>
    </div>
  );
}
