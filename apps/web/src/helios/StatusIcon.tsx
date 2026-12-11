import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { HeliosRisk } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";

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

/** A thread's status for Helios's icons, with the words its tooltip shows. */
export function useThreadStatus(thread: EnvironmentThreadShell): {
  readonly status: HeliosStatus;
  readonly label: string;
} {
  const gt = useGT();
  const m = useMessages();
  const pill = resolveThreadStatusPill({ thread });
  if (pill !== null) {
    const status = PILL_STATUS.find(([label]) => label === pill.label)?.[1] ?? "waiting";
    return { status, label: m(pill.label) };
  }
  if (isSettled(thread)) return { status: "settled", label: gt`Settled` };
  if (thread.latestRun === null) return { status: "new", label: gt`Not started` };
  return { status: "idle", label: gt`Idle` };
}

// A glyph drawn on a filled circle takes the page's colour, so it reads as cut out.
const CUT = "stroke-background";

/** Linear-style status circles in Helios's colours: rings for quiet, fills for news. */
export function StatusGlyph(props: { readonly status: HeliosStatus; readonly className?: string }) {
  const { status } = props;
  const color = {
    working: "text-helios-working",
    approval: "text-helios-needs",
    input: "text-helios-needs",
    plan: "text-helios-needs",
    done: "text-helios-done",
    failed: "text-helios-failed",
    waiting: "text-helios-quiet",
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
      strokeWidth="1.5"
      {...(status === "new" ? { strokeDasharray: "1.6 1.9" } : {})}
    />
  );
  const filled = <circle cx="7" cy="7" r="6.5" fill="currentColor" />;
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
    waiting: (
      <>
        {ring}
        <circle cx="7" cy="7" r="1.5" fill="currentColor" />
      </>
    ),
    idle: ring,
    new: ring,
    approval: (
      <>
        {filled}
        <path d="M7 4v3.6M7 10.1v.1" className={CUT} strokeWidth="1.7" strokeLinecap="round" />
      </>
    ),
    input: (
      <>
        {filled}
        <path
          d="M5.4 5.5a1.7 1.7 0 1 1 2.3 1.6c-.5.2-.7.5-.7 1M7 10.2v.1"
          fill="none"
          className={CUT}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </>
    ),
    done: (
      <>
        {filled}
        <path
          d="m4.4 7.2 1.8 1.8 3.5-3.7"
          fill="none"
          className={CUT}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
    settled: (
      <>
        {filled}
        <path
          d="m4.4 7.2 1.8 1.8 3.5-3.7"
          fill="none"
          className={CUT}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
    failed: (
      <>
        {filled}
        <path d="m5 5 4 4m0-4-4 4" className={CUT} strokeWidth="1.6" strokeLinecap="round" />
      </>
    ),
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

/** A thread's status circle, with its words on hover. */
export function ThreadStatusIcon(props: {
  readonly thread: EnvironmentThreadShell;
  readonly className?: string;
}) {
  const { status, label } = useThreadStatus(props.thread);
  return (
    <SharedTooltipTrigger
      label={label}
      render={<span role="img" aria-label={label} className="inline-flex shrink-0" />}
    >
      <StatusGlyph status={status} {...(props.className ? { className: props.className } : {})} />
    </SharedTooltipTrigger>
  );
}

/** Risk in the place of Linear's priority: bars for low and medium, a filled mark for high. */
export function RiskIcon(props: { readonly risk: HeliosRisk | null }) {
  const gt = useGT();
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
          <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="currentColor" />
          <path d="M8 4.5v4.2M8 11.3v.1" className={CUT} strokeWidth="1.8" strokeLinecap="round" />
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
