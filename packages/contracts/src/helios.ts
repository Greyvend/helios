import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const HeliosInboxSource = Schema.Literals(["slack", "linear", "gmail", "github", "other"]);
export type HeliosInboxSource = typeof HeliosInboxSource.Type;

/**
 * `resolved`: a later scan no longer reported it (answered or read at the source).
 * `later`: hidden until `snoozedUntil`, then open again.
 */
export const HeliosInboxState = Schema.Literals(["open", "later", "done", "dismissed", "resolved"]);
export type HeliosInboxState = typeof HeliosInboxState.Type;

const Tier = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 })).annotate({
  description:
    "0: someone outside waits today or prod is affected. 1: blocked on the user's decision. 2: ready for review, a mention or assignment. 3: FYI.",
});

const ScannedItemFields = {
  source: HeliosInboxSource,
  externalId: TrimmedNonEmptyString.annotate({
    description:
      "Stable id at the source: Slack channel:ts, Linear notification id, Gmail thread id.",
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
  at: IsoDateTime.annotate({ description: "When it happened at the source, ISO with offset." }),
};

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

export const HeliosInboxSnapshot = Schema.Struct({
  items: Schema.Array(HeliosInboxItem),
  lastScan: Schema.NullOr(HeliosInboxScan),
  /** Absent from servers before job reports. */
  jobs: Schema.optional(Schema.Array(HeliosJobReport)),
});
export type HeliosInboxSnapshot = typeof HeliosInboxSnapshot.Type;

export const HeliosInboxListInput = Schema.Struct({
  includeClosed: Schema.optional(Schema.Boolean).annotate({
    description: "Also return done, dismissed and resolved items. Default false.",
  }),
});
export type HeliosInboxListInput = typeof HeliosInboxListInput.Type;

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

export class HeliosInboxError extends Schema.TaggedError<HeliosInboxError>()("HeliosInboxError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
