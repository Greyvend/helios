import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ContextMenuItem } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useId, type MouseEvent } from "react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { readLocalApi } from "~/localApi";
import { cn } from "~/lib/utils";
import { ownPriority, type Priority, useSetThreadPriority, useThreadPriority } from "./priority";
import { StatusGlyph, ThreadAttentionDot, useThreadStatus } from "./StatusIcon";

const BARS = [
  [1.5, 9.5, 4.5],
  [6.5, 6, 8],
  [11.5, 2.5, 11.5],
] as const;
const LIT: Record<Exclude<Priority, "urgent" | "none">, number> = { high: 3, medium: 2, low: 1 };
const TONE: Record<Exclude<Priority, "urgent" | "none">, string> = {
  high: "fill-helios-high",
  medium: "fill-helios-medium",
  low: "fill-helios-low",
};

/** Linear's priority mark: rising bars, a red square for urgent and dashes for none. */
function PriorityGlyph(props: { readonly priority: Priority; readonly className?: string }) {
  const maskId = useId();
  const { priority } = props;
  const className = cn("size-3.5 shrink-0", props.className);
  if (priority === "urgent") {
    return (
      <svg aria-hidden viewBox="0 0 16 16" className={cn(className, "text-helios-urgent")}>
        <mask id={maskId}>
          <rect width="16" height="16" className="fill-white" />
          <path
            d="M8 4.2v4.6M8 11.6v.1"
            className="stroke-black"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </mask>
        <rect
          x="1"
          y="1"
          width="14"
          height="14"
          rx="3.5"
          fill="currentColor"
          mask={`url(#${maskId})`}
        />
      </svg>
    );
  }
  if (priority === "none") {
    return (
      <svg aria-hidden viewBox="0 0 16 16" className={cn(className, "text-helios-quiet/45")}>
        {BARS.map(([x]) => (
          <rect key={x} x={x} y="7.25" width="3" height="1.5" rx=".75" fill="currentColor" />
        ))}
      </svg>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={className}>
      {BARS.map(([x, y, height], index) => (
        <rect
          key={x}
          x={x}
          y={y}
          width="3"
          height={height}
          rx="1"
          className={index < LIT[priority] ? TONE[priority] : "fill-foreground/12"}
        />
      ))}
    </svg>
  );
}

function usePriorityLabels() {
  const gt = useGT();
  return {
    urgent: gt`Urgent`,
    high: gt`High`,
    medium: gt`Medium`,
    low: gt`Low`,
    none: gt`No priority`,
  } satisfies Record<Priority, string>;
}

/** The Priority choices for a thread's menus; `priority:linear` clears Serge's own choice. */
export function usePriorityMenu() {
  const gt = useGT();
  const labels = usePriorityLabels();
  const setPriority = useSetThreadPriority();
  const items = (thread: EnvironmentThreadShell, hasTicket: boolean) => {
    const own = ownPriority(thread);
    return [
      ...(["urgent", "high", "medium", "low", "none"] as const).map(
        (priority): ContextMenuItem => ({
          id: `priority:${priority}`,
          label: labels[priority],
          checked: own === priority,
        }),
      ),
      ...(hasTicket
        ? [
            {
              id: "priority:linear",
              label: gt`Use Linear's priority`,
              checked: own === null,
              separatorBefore: true,
            },
          ]
        : []),
    ];
  };
  /** Applies a picked menu id; false when the id is not a priority choice. */
  const apply = (thread: EnvironmentThreadShell, picked: string | null) => {
    if (picked === null || !picked.startsWith("priority:")) return false;
    const choice = picked.slice("priority:".length);
    const priority = (["urgent", "high", "medium", "low", "none"] as const).find(
      (level) => level === choice,
    );
    void setPriority(thread, priority ?? null);
    return true;
  };
  return { items, apply };
}

const STATUS_FIRST = new Set(["working", "approval", "input", "plan", "failed", "waiting"]);

/** What a thread's lead icon shows: its status while it works or waits on Serge, else its priority. */
function useThreadLead(thread: EnvironmentThreadShell, ticketId: string | null) {
  const gt = useGT();
  const labels = usePriorityLabels();
  const { status, attention, description } = useThreadStatus(thread);
  const { priority, fromLinear } = useThreadPriority(thread, ticketId);
  const priorityLabel = fromLinear
    ? gt`${{ priority: labels[priority] }} (from Linear)`
    : labels[priority];
  return {
    showsStatus: STATUS_FIRST.has(status),
    status,
    attention,
    description,
    priority,
    priorityLabel,
  };
}

/** The lead glyph alone, for a tab, whose own tooltip already names the status. */
export function ThreadLeadGlyph(props: {
  readonly thread: EnvironmentThreadShell;
  readonly ticketId: string | null;
}) {
  const lead = useThreadLead(props.thread, props.ticketId);
  return lead.showsStatus ? (
    <StatusGlyph status={lead.status} variant="thread" className="size-3" />
  ) : (
    <PriorityGlyph priority={lead.priority} className="size-3" />
  );
}

/** A Threads row's lead icon. A click on a priority picks another, as in Linear. */
export function ThreadLeadIcon(props: {
  readonly thread: EnvironmentThreadShell;
  readonly ticketId: string | null;
}) {
  const { thread } = props;
  const gt = useGT();
  const lead = useThreadLead(thread, props.ticketId);
  const menu = usePriorityMenu();
  const label = lead.showsStatus ? lead.description : `${lead.priorityLabel} · ${lead.description}`;

  const pick = async (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const api = readLocalApi();
    if (api === undefined) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const picked = await api.contextMenu.show(
      menu.items(thread, props.ticketId !== null),
      { x: bounds.left, y: bounds.bottom + 4 },
      contextMenuSourceOf(event),
    );
    menu.apply(thread, picked);
  };

  return (
    <SharedTooltipTrigger
      label={label}
      render={
        lead.showsStatus ? (
          <span role="img" aria-label={label} className="relative inline-flex shrink-0" />
        ) : (
          <button
            type="button"
            aria-label={gt`Priority: ${{ priority: lead.priorityLabel }}. Change priority`}
            className="relative inline-flex shrink-0 cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            onClick={(event) => void pick(event)}
            onDoubleClick={(event) => event.stopPropagation()}
          />
        )
      }
    >
      {lead.showsStatus ? (
        <StatusGlyph status={lead.status} variant="thread" className="size-3" />
      ) : (
        <PriorityGlyph priority={lead.priority} />
      )}
      <ThreadAttentionDot attention={lead.attention} className="absolute -end-1 -top-0.5 size-1" />
    </SharedTooltipTrigger>
  );
}
