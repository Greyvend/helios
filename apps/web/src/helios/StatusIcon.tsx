import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type { HeliosRisk } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";
import { useId } from "react";

import { resolveThreadStatusPill } from "~/components/Sidebar.logic";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { isSettled } from "./settled";

export type HeliosStatus =
  | "working"
  | "approval"
  | "input"
  | "plan"
  | "done"
  | "failed"
  | "waiting"
  | "idle"
  | "new"
  | "settled";

// T3 Code's status pill, read by its label: the same msg() strings it returns.
const PILL_STATUS: ReadonlyArray<readonly [string, HeliosStatus]> = [
  [msg("Pending Approval"), "approval"],
  [msg("Awaiting Input"), "input"],
  [msg("Guest Request"), "input"],
  [msg("Working"), "working"],
  [msg("Connecting"), "working"],
  [msg("Failed"), "failed"],
  [msg("Plan Ready"), "plan"],
  [msg("Completed"), "done"],
];

type ThreadAttention = "action" | "unread";

export function useThreadStatus(thread: EnvironmentThreadShell) {
  const gt = useGT();
  const m = useMessages();
  const pill = resolveThreadStatusPill({ thread, includeSeenRuns: true });
  const pillStatus = PILL_STATUS.find(([label]) => label === pill?.label)?.[1] ?? "waiting";
  const settled =
    (pill === null || pillStatus === "done" || pillStatus === "failed") && isSettled(thread);
  const { status, label } = settled
    ? { status: "settled" as const, label: gt`Settled` }
    : pill !== null
      ? { status: pillStatus, label: m(pill.label) }
      : thread.latestRun === null
        ? { status: "new" as const, label: gt`Not started` }
        : { status: "idle" as const, label: gt`Idle` };
  const attention: ThreadAttention | null =
    status === "input" || status === "approval" || status === "plan"
      ? "action"
      : !settled && (hasUnseenCompletion(thread) || hasUnseenRunFailure(thread))
        ? "unread"
        : null;
  const description =
    attention === "action"
      ? `${label} · ${gt`Needs attention`}`
      : attention === "unread"
        ? `${label} · ${gt`Unread`}`
        : label;
  return { status, attention, description };
}

export function StatusGlyph(props: {
  readonly status: HeliosStatus;
  readonly variant?: "thread" | "task";
  readonly className?: string;
}) {
  const { status } = props;
  const thread = props.variant === "thread";
  const maskId = useId();
  const color = {
    working: "text-helios-working",
    approval: "text-helios-needs",
    input: "text-helios-needs",
    plan: "text-helios-needs",
    done: thread ? "text-helios-quiet" : "text-helios-done",
    failed: "text-helios-failed",
    waiting: thread ? "text-helios-needs" : "text-helios-quiet",
    idle: "text-helios-quiet",
    new: "text-helios-quiet",
    settled: "text-helios-quiet/60",
  }[status];
  const ring = (
    <circle
      cx="7"
      cy="7"
      r="6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      {...(status === "new" ? { strokeDasharray: "1.4 1.74", strokeDashoffset: "0.65" } : {})}
    />
  );
  // The mark is cut out of the disc, so the row's own background shows through it.
  const cut = (mark: string, width: number) => (
    <>
      <mask id={maskId}>
        <rect width="14" height="14" className="fill-white" />
        <path
          d={mark}
          fill="none"
          className="stroke-black"
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <circle cx="7" cy="7" r="7" fill="currentColor" mask={`url(#${maskId})`} />
    </>
  );
  const check = "m4.1 7.3 2 2 3.8-4.1";
  const framed = (mark: string) => (
    <>
      {ring}
      <path
        d={mark}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
  const full = (
    <>
      {ring}
      <circle cx="7" cy="7" r="3.5" fill="currentColor" />
    </>
  );
  const glyph = {
    working: (
      <>
        {ring}
        <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />
      </>
    ),
    plan: (
      <>
        {ring}
        <path d="M7 3.5a3.5 3.5 0 1 1-3.5 3.5H7z" fill="currentColor" />
      </>
    ),
    waiting: thread ? (
      framed("M5.7 5.2v3.6m2.6-3.6v3.6")
    ) : (
      <>
        {ring}
        <circle cx="7" cy="7" r="1.75" fill="currentColor" />
      </>
    ),
    idle: ring,
    new: ring,
    approval: thread ? framed("M7 4.25v3.15M7 9.6v.05") : cut("M7 3.9v3.7M7 10.1v.05", 1.8),
    input: thread
      ? framed("M5.4 5.55a1.6 1.6 0 1 1 2.25 1.46C7.2 7.21 7 7.48 7 8M7 9.7v.05")
      : cut("M5.3 5.4a1.75 1.75 0 1 1 2.4 1.65c-.5.2-.7.5-.7 1M7 10.15v.05", 1.6),
    done: thread ? full : cut(check, 1.75),
    settled: thread ? full : cut(check, 1.75),
    failed: thread
      ? framed("m5.4 5.4 3.2 3.2m0-3.2-3.2 3.2")
      : cut("m4.9 4.9 4.2 4.2m0-4.2-4.2 4.2", 1.75),
  }[status];
  return (
    <svg
      aria-hidden
      viewBox="0 0 14 14"
      className={cn("size-3.5 shrink-0", color, props.className)}
    >
      {glyph}
    </svg>
  );
}

export function ThreadAttentionDot(props: {
  readonly attention: ThreadAttention | null;
  readonly className?: string;
}) {
  if (props.attention === null) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        props.attention === "action" ? "bg-helios-needs" : "bg-helios-working",
        props.className,
      )}
    />
  );
}

export function ThreadStatusIcon(props: { readonly thread: EnvironmentThreadShell }) {
  const { status, attention, description } = useThreadStatus(props.thread);
  return (
    <SharedTooltipTrigger
      label={description}
      render={
        <span role="img" aria-label={description} className="relative inline-flex shrink-0" />
      }
    >
      <StatusGlyph status={status} variant="thread" className="size-3" />
      <ThreadAttentionDot attention={attention} className="absolute -end-1 -top-0.5 size-1" />
    </SharedTooltipTrigger>
  );
}

/** Risk in the place of Linear's priority: bars for low and medium, a filled mark for high. */
export function RiskIcon(props: { readonly risk: HeliosRisk | null }) {
  const gt = useGT();
  const maskId = useId();
  if (props.risk === null) {
    return (
      <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 text-helios-quiet/50">
        <path
          d="M3 8h2m2 0h2m2 0h2"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  const label =
    props.risk === "low"
      ? gt`Low risk: safe to go`
      : props.risk === "medium"
        ? gt`Medium risk: skim first`
        : gt`High risk: review carefully`;
  const lit = props.risk === "low" ? 1 : 2;
  const tone = props.risk === "low" ? "fill-helios-done" : "fill-helios-needs";
  return (
    <SharedTooltipTrigger
      label={label}
      render={<span role="img" aria-label={label} className="inline-flex shrink-0" />}
    >
      {props.risk === "high" ? (
        <svg aria-hidden viewBox="0 0 16 16" className="size-4 text-helios-failed">
          <mask id={maskId}>
            <rect width="16" height="16" className="fill-white" />
            <path
              d="M8 4.5v4.2M8 11.3v.1"
              className="stroke-black"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </mask>
          <rect
            x="1.5"
            y="1.5"
            width="13"
            height="13"
            rx="3"
            fill="currentColor"
            mask={`url(#${maskId})`}
          />
        </svg>
      ) : (
        <svg aria-hidden viewBox="0 0 16 16" className="size-4">
          {[
            [2, 9, 4],
            [6.5, 6, 7],
            [11, 3, 10],
          ].map(([x, y, h], index) => (
            <rect
              key={x}
              x={x}
              y={y}
              width="3"
              height={h}
              rx=".8"
              className={index < lit ? tone : "fill-helios-quiet/35"}
            />
          ))}
        </svg>
      )}
    </SharedTooltipTrigger>
  );
}
