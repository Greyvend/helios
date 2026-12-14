import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  NonNegativeInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

export const HELIOS_ORCHESTRATOR_TAG = "helios:orchestrator";
/** A project's main chat: its heading on Threads opens it. */
export const HELIOS_PROJECT_HOME_TAG = "helios:project-home";
export const HELIOS_INBOX_SCAN_TITLE = "Helios inbox scan";

/** `claude`: a Claude Desktop thread whose newest turn waits on the user. */
export const HeliosInboxSource = Schema.Literals([
  "slack",
  "linear",
  "gmail",
  "github",
  "claude",
  "other",
  "helios",
  "manual",
  "todoist",
]);
export type HeliosInboxSource = typeof HeliosInboxSource.Type;

/**
 * `resolved`: a later scan no longer reported it (answered or read at the source).
 * `later`: hidden until `snoozedUntil`, then open again.
 */
export const HeliosInboxState = Schema.Literals(["open", "later", "done", "dismissed", "resolved"]);
export type HeliosInboxState = typeof HeliosInboxState.Type;

const Tier = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 })).annotate({
  description:
    "0: someone outside waits today or prod is affected. 1: blocked on the user's decision. 2: a review, merge or question for the user. 3: a soft ask.",
});

/** How much a careless yes could hurt; Helios shows it as a green, yellow or red badge. */
export const HeliosRisk = Schema.Literals(["low", "medium", "high"]).annotate({
  description:
    "The harm if the user says yes without reading closely. low: small and easy to undo (logging, docs, tests, a draft). medium: others see it or it ships, but it can be undone. high: security, secrets, permissions, customer or prod data, money, compliance, or anything that can't be undone.",
});
export type HeliosRisk = typeof HeliosRisk.Type;

const InboxDetails = {
  summary: Schema.optional(TrimmedNonEmptyString),
  action: Schema.optional(TrimmedNonEmptyString),
  decision: Schema.optional(TrimmedNonEmptyString),
  suggestions: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
};

export const HeliosInboxCreateInput = Schema.Struct({
  title: TrimmedNonEmptyString,
  ...InboxDetails,
  url: Schema.optional(TrimmedNonEmptyString),
});
export type HeliosInboxCreateInput = typeof HeliosInboxCreateInput.Type;

const ScannedItemFields = {
  ...InboxDetails,
  mailMessageId: Schema.optional(
    TrimmedNonEmptyString.annotate({
      description:
        "Exact RFC Message-ID header of the email, including brackets if present. Not the mail tool's own message or thread id.",
    }),
  ),
  source: HeliosInboxSource,
  externalId: TrimmedNonEmptyString.annotate({
    description:
      "Stable id at the source: Slack channel:ts, Linear notification id, Gmail thread id, Claude Desktop session id.",
  }),
  title: TrimmedNonEmptyString.annotate({
    description: "One line, at most 100 characters, starting with what the user does.",
  }),
  who: Schema.NullOr(Schema.String),
  quote: Schema.NullOr(Schema.String).annotate({
    description: "Verbatim excerpt, at most 200 characters.",
  }),
  url: Schema.NullOr(Schema.String).annotate({ description: "https permalink, never invented." }),
  tier: Tier,
  risk: Schema.optional(Schema.NullOr(HeliosRisk)),
  at: IsoDateTime.annotate({ description: "When it happened at the source, ISO with offset." }),
};

/** A decision a thread's work waits on; To-do shows it under Waiting on you. */
export const HeliosTodoAskInput = Schema.Struct({
  threadId: Schema.optional(ThreadId).annotate({
    description: "The thread whose work waits on the user. Omit for this thread.",
  }),
  title: ScannedItemFields.title,
  ...InboxDetails,
  tier: Schema.optional(Tier),
  risk: Schema.optional(HeliosRisk),
});
export type HeliosTodoAskInput = typeof HeliosTodoAskInput.Type;

export const HeliosInboxItem = Schema.Struct({
  id: TrimmedNonEmptyString,
  ...ScannedItemFields,
  state: HeliosInboxState,
  snoozedUntil: Schema.NullOr(IsoDateTime),
  threadId: Schema.NullOr(ThreadId),
  firstSeenAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type HeliosInboxItem = typeof HeliosInboxItem.Type;

export const HeliosInboxSourceScan = Schema.Struct({
  source: HeliosInboxSource,
  ok: Schema.Boolean,
  error: Schema.optional(Schema.NullOr(Schema.String)),
});
export type HeliosInboxSourceScan = typeof HeliosInboxSourceScan.Type;

export const HeliosInboxScan = Schema.Struct({
  at: IsoDateTime,
  sources: Schema.Array(HeliosInboxSourceScan),
  note: Schema.NullOr(Schema.String),
});
export type HeliosInboxScan = typeof HeliosInboxScan.Type;

export const HeliosJobReport = Schema.Struct({
  job: TrimmedNonEmptyString.annotate({ description: "The scheduled task's title." }),
  summary: TrimmedNonEmptyString.annotate({ description: "One line: what this run found or did." }),
  at: IsoDateTime,
});
export type HeliosJobReport = typeof HeliosJobReport.Type;

export const HeliosPriority = Schema.Struct({
  title: TrimmedNonEmptyString.annotate({
    description: "What gets done today, at most 100 characters, in the user's words where given.",
  }),
  why: Schema.NullOr(Schema.String).annotate({ description: "One line: why it matters today." }),
  status: Schema.Literals(["todo", "doing", "done", "dropped"]),
  threadIds: Schema.Array(ThreadId).annotate({
    description: "The Helios threads moving it. Empty for work only the user can do.",
  }),
  links: Schema.Array(
    Schema.Struct({ label: TrimmedNonEmptyString, url: TrimmedNonEmptyString }),
  ).annotate({ description: "Tickets, PRs, docs or threads at the source; https only." }),
});
export type HeliosPriority = typeof HeliosPriority.Type;

const PriorityDate = TrimmedNonEmptyString.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({
  description: "The user's local day, YYYY-MM-DD.",
});

const TodoistDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
const TodoistTask = Schema.Struct({
  id: TrimmedNonEmptyString,
  title: TrimmedNonEmptyString,
  url: TrimmedNonEmptyString.check(Schema.isPattern(/^https:\/\/(?:app\.)?todoist\.com\//)),
  dueDate: TodoistDate,
  priority: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 4 })).annotate({
    description: "Todoist API priority: 4 is highest, 1 is normal.",
  }),
});
export const HeliosTodoistSyncInput = Schema.Struct({
  date: TodoistDate,
  tasks: Schema.Array(TodoistTask).annotate({
    description:
      "Complete successful read of incomplete Todoist tasks due on or before date. Do not call after a partial read.",
  }),
});
export type HeliosTodoistSyncInput = typeof HeliosTodoistSyncInput.Type;

export const HeliosPriorities = Schema.Struct({
  date: PriorityDate,
  setAt: IsoDateTime,
  items: Schema.Array(HeliosPriority),
});
export type HeliosPriorities = typeof HeliosPriorities.Type;

export const HeliosPrioritiesSetInput = Schema.Struct({
  date: PriorityDate,
  items: Schema.Array(HeliosPriority).annotate({
    description: "The whole list in the user's order, at most 7. Replaces the stored list.",
  }),
});
export type HeliosPrioritiesSetInput = typeof HeliosPrioritiesSetInput.Type;

/** A Helios.app built from the repo and staged by `vp run helios:rebuild`, waiting for a restart. */
export const HeliosAppUpdate = Schema.Struct({
  commit: TrimmedNonEmptyString,
  subject: Schema.String,
  builtAt: IsoDateTime,
});
export type HeliosAppUpdate = typeof HeliosAppUpdate.Type;

export const HeliosInboxSnapshot = Schema.Struct({
  items: Schema.Array(HeliosInboxItem),
  lastScan: Schema.NullOr(HeliosInboxScan),
  /** Absent from servers before job reports. */
  jobs: Schema.optional(Schema.Array(HeliosJobReport)),
  /** The daily check-in's priorities; absent from servers before check-ins. */
  priorities: Schema.optional(Schema.NullOr(HeliosPriorities)),
  /** Threads created by a scheduled job; live subscriptions only. */
  scheduledThreadIds: Schema.optional(Schema.Array(Schema.String)),
  /** Threads copied from local Claude sessions; live subscriptions only. */
  importedThreadIds: Schema.optional(Schema.Array(Schema.String)),
  /** Set only inside the desktop app, while a rebuilt Helios waits for a restart. */
  appUpdate: Schema.optional(Schema.NullOr(HeliosAppUpdate)),
  /** Ticket ids each thread's first message names, by thread id; live subscriptions only. */
  threadTickets: Schema.optional(Schema.Record(Schema.String, Schema.Array(Schema.String))),
  /** The thread whose agent started each thread, by thread id; live subscriptions only. */
  threadParents: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  /** When Helios resumed each thread whose latest turn is a resume after a restart; live only. */
  resumedThreads: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});
export type HeliosInboxSnapshot = typeof HeliosInboxSnapshot.Type;

export const HeliosInboxListInput = Schema.Struct({
  includeClosed: Schema.optional(Schema.Boolean).annotate({
    description: "Also return done, dismissed and resolved items. Default false.",
  }),
});
export type HeliosInboxListInput = typeof HeliosInboxListInput.Type;

export const HeliosInboxLiveInput = Schema.Struct({
  ...HeliosInboxListInput.fields,
  includeThreadPreviews: Schema.optional(Schema.Boolean),
});
export type HeliosInboxLiveInput = typeof HeliosInboxLiveInput.Type;

export const HeliosInboxLiveSnapshot = Schema.Struct({
  ...HeliosInboxSnapshot.fields,
  threadPreviews: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});
export type HeliosInboxLiveSnapshot = typeof HeliosInboxLiveSnapshot.Type;

export const HeliosInboxSyncInput = Schema.Struct({
  items: Schema.Array(Schema.Struct(ScannedItemFields)).annotate({
    description:
      "Everything still waiting on the user at each scanned source, not only what is new.",
  }),
  sources: Schema.Array(HeliosInboxSourceScan).annotate({
    description:
      "Each source you scanned. For an ok source, open items missing from `items` become resolved; a failed source keeps its items.",
  }),
  note: Schema.optional(Schema.NullOr(Schema.String)),
});
export type HeliosInboxSyncInput = typeof HeliosInboxSyncInput.Type;

export const HeliosInboxSyncResult = Schema.Struct({
  added: NonNegativeInt,
  updated: NonNegativeInt,
  resolved: NonNegativeInt,
  open: NonNegativeInt,
});
export type HeliosInboxSyncResult = typeof HeliosInboxSyncResult.Type;

export const HeliosInboxUpdateInput = Schema.Struct({
  ids: Schema.Array(TrimmedNonEmptyString),
  state: HeliosInboxState,
  snoozedUntil: Schema.optional(Schema.NullOr(IsoDateTime)),
  threadId: Schema.optional(Schema.NullOr(ThreadId)),
});
export type HeliosInboxUpdateInput = typeof HeliosInboxUpdateInput.Type;

export const HeliosInboxUpdateResult = Schema.Struct({ updated: NonNegativeInt });
export type HeliosInboxUpdateResult = typeof HeliosInboxUpdateResult.Type;

export const HeliosJobReportInput = Schema.Struct({
  job: HeliosJobReport.fields.job,
  summary: HeliosJobReport.fields.summary,
});
export type HeliosJobReportInput = typeof HeliosJobReportInput.Type;

export const HeliosAppUpdateApplyInput = Schema.Struct({ commit: TrimmedNonEmptyString });
export type HeliosAppUpdateApplyInput = typeof HeliosAppUpdateApplyInput.Type;

export class HeliosInboxError extends Schema.TaggedError<HeliosInboxError>()("HeliosInboxError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/** Opens the thread behind an inbox item, importing its session into Helios the first time. */
/** A command Serge ran from a code block; the thread hears how it ended. */
export const HeliosTerminalRunInput = Schema.Struct({
  threadId: ThreadId,
  terminalId: TrimmedNonEmptyString,
  command: TrimmedNonEmptyString,
});
export type HeliosTerminalRunInput = typeof HeliosTerminalRunInput.Type;

export const HeliosInboxOpenInput = Schema.Struct({ id: TrimmedNonEmptyString });
export type HeliosInboxOpenInput = typeof HeliosInboxOpenInput.Type;
export const HeliosInboxOpenResult = Schema.Struct({ threadId: ThreadId });
export type HeliosInboxOpenResult = typeof HeliosInboxOpenResult.Type;

export const HeliosTicketInput = Schema.Struct({ id: TrimmedNonEmptyString });

/** Linear's priority number: 0 no priority, 1 urgent, 2 high, 3 medium, 4 low. */
export const HeliosTicketPrioritiesInput = Schema.Struct({
  ids: Schema.Array(TrimmedNonEmptyString).check(Schema.isMaxLength(100)),
});
export const HeliosTicketPrioritiesResult = Schema.Struct({
  priorities: Schema.Record(Schema.String, Schema.Int),
});
export type HeliosTicketPrioritiesResult = typeof HeliosTicketPrioritiesResult.Type;

/** Lists a thread under another project. It keeps its folder, branch and conversation. */
export const HeliosThreadMoveInput = Schema.Struct({ threadId: ThreadId, projectId: ProjectId });
export const HeliosThreadMoveResult = Schema.Struct({ moved: Schema.Boolean });

/** A Linear issue as its hover card shows it. */
export const HeliosTicket = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  url: Schema.String,
  state: Schema.NullOr(
    Schema.Struct({ name: Schema.String, type: Schema.String, color: Schema.String }),
  ),
  assignee: Schema.NullOr(Schema.String),
  team: Schema.NullOr(Schema.String),
  project: Schema.NullOr(Schema.String),
  updatedAt: Schema.String,
  dueDate: Schema.NullOr(Schema.String),
});
export type HeliosTicket = typeof HeliosTicket.Type;

export const HeliosTicketResult = Schema.Union([
  Schema.Struct({ status: Schema.Literal("found"), ticket: HeliosTicket }),
  Schema.Struct({ status: Schema.Literal("not-connected") }),
  Schema.Struct({ status: Schema.Literal("not-found") }),
  Schema.Struct({ status: Schema.Literal("failed"), reason: Schema.String }),
]);
export type HeliosTicketResult = typeof HeliosTicketResult.Type;

/** A conservative subset of RFC Message-ID values suitable for a macOS message: deep link. */
const SAFE_MAIL_MESSAGE_ID = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+$/i;

export function heliosMailMessageUrl(header: string): string | null {
  const match = /^(?:<([^<>]+)>|([^<>]+))$/.exec(header.trim());
  const id = match?.[1] ?? match?.[2];
  return id === undefined || !SAFE_MAIL_MESSAGE_ID.test(id)
    ? null
    : `message://%3C${encodeURIComponent(id)}%3E`;
}

export function isHeliosMailMessageUrl(raw: string): boolean {
  const match = /^message:\/\/(%3C.+%3E)$/.exec(raw);
  if (!match?.[1]) return false;
  try {
    return heliosMailMessageUrl(decodeURIComponent(match[1])) === raw;
  } catch {
    return false;
  }
}
