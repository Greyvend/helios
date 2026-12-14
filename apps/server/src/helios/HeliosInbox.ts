// Helios keeps its inbox outside the numbered migrations so upstream migrations never collide
// with it: the tables are created here, idempotently, when the service starts.
import {
  ThreadId,
  type HeliosInboxCreateInput,
  type HeliosTodoAskInput,
  type HeliosAppUpdateApplyInput,
  HeliosInboxError,
  HeliosInboxItem,
  HeliosInboxScan,
  type HeliosInboxListInput,
  type HeliosInboxLiveInput,
  type HeliosInboxLiveSnapshot,
  type HeliosInboxSnapshot,
  type HeliosInboxState,
  type HeliosInboxSyncInput,
  type HeliosInboxSyncResult,
  type HeliosInboxUpdateInput,
  type HeliosInboxUpdateResult,
  HeliosJobReport,
  HeliosTodoistSyncInput,
  type HeliosJobReportInput,
  HeliosPriorities,
  type HeliosPrioritiesSetInput,
  ticketIds,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";

import * as HeliosAppUpdate from "./HeliosAppUpdate.ts";

const OPEN_STATES: ReadonlySet<HeliosInboxState> = new Set(["open", "later"]);
const CLOSED_RETENTION_DAYS = 14;

export class HeliosInbox extends Context.Service<
  HeliosInbox,
  {
    readonly snapshot: (
      input: HeliosInboxListInput,
    ) => Effect.Effect<HeliosInboxSnapshot, HeliosInboxError>;
    readonly subscribe: (
      input: HeliosInboxLiveInput,
    ) => Stream.Stream<HeliosInboxLiveSnapshot, HeliosInboxError>;
    readonly create: (
      input: HeliosInboxCreateInput,
    ) => Effect.Effect<HeliosInboxItem, HeliosInboxError>;
    readonly ask: (
      input: HeliosTodoAskInput & { readonly threadId: ThreadId },
    ) => Effect.Effect<HeliosInboxItem, HeliosInboxError>;
    readonly syncTodoist: (
      input: HeliosTodoistSyncInput,
    ) => Effect.Effect<HeliosInboxSyncResult, HeliosInboxError>;
    readonly sync: (
      input: HeliosInboxSyncInput,
    ) => Effect.Effect<HeliosInboxSyncResult, HeliosInboxError>;
    readonly update: (
      input: HeliosInboxUpdateInput,
    ) => Effect.Effect<HeliosInboxUpdateResult, HeliosInboxError>;
    readonly reportJob: (input: HeliosJobReportInput) => Effect.Effect<void, HeliosInboxError>;
    readonly setPriorities: (
      input: HeliosPrioritiesSetInput,
    ) => Effect.Effect<HeliosPriorities, HeliosInboxError>;
    /** Quits the desktop app, installs the staged build and reopens it. */
    readonly applyAppUpdate: (
      input: HeliosAppUpdateApplyInput,
    ) => Effect.Effect<void, HeliosInboxError>;
  }
>()("t3/helios/HeliosInbox") {}

const decodeItem = Schema.decodeUnknownEffect(Schema.fromJsonString(HeliosInboxItem));
const decodeScan = Schema.decodeUnknownEffect(Schema.fromJsonString(HeliosInboxScan));
const decodeJob = Schema.decodeUnknownEffect(Schema.fromJsonString(HeliosJobReport));
const encodeScan = Schema.encodeEffect(Schema.fromJsonString(HeliosInboxScan));
const encodeJob = Schema.encodeEffect(Schema.fromJsonString(HeliosJobReport));
const decodePriorities = Schema.decodeUnknownEffect(Schema.fromJsonString(HeliosPriorities));
const encodePriorities = Schema.encodeEffect(Schema.fromJsonString(HeliosPriorities));
const TodoistSnapshotJson = Schema.fromJsonString(HeliosTodoistSyncInput);
const decodeTodoistSnapshot = Schema.decodeUnknownEffect(TodoistSnapshotJson);
const encodeTodoistSnapshot = Schema.encodeEffect(TodoistSnapshotJson);
const inboxError = (message: string) => (cause: unknown) =>
  new HeliosInboxError({ message, cause });

const time = (iso: string) => {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? 0 : value;
};

const sameSuggestions = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.length === b.length &&
    a.every((value, i) => value === b[i]));

// "Start a thread from here" opens the new thread with `From [title](t3-thread://…):`.
const STARTED_FROM = /^From \[(?:\\.|[^\]\\])*\]\((?:<([^>]+)>|([^)\s]+))\):/;

/** The thread a message's opening `From [title](link):` names, or null. */
const startedFromThread = (text: string | null): string | null => {
  const match = text === null ? null : STARTED_FROM.exec(text);
  const href = match?.[1] ?? match?.[2];
  return href === undefined ? null : (parseThreadLinkHref(href)?.threadId ?? null);
};

const sortItems = (items: ReadonlyArray<HeliosInboxItem>) =>
  [...items].sort(
    (a, b) =>
      a.tier - b.tier ||
      Number(b.source === "todoist") - Number(a.source === "todoist") ||
      (a.source === "todoist"
        ? time(a.at) - time(b.at) || a.externalId.localeCompare(b.externalId)
        : time(b.at) - time(a.at)),
  );

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;
  yield* sql`
    CREATE TABLE IF NOT EXISTS helios_inbox_items (
      id TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      data TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS helios_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS helios_thread_sources (
      session_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL
    )
  `;
  // Notifications re-send the whole snapshot, so a slow subscriber needs only the newest signal.
  const changes = yield* PubSub.sliding<void>(1);
  const notify = PubSub.publish(changes, undefined).pipe(Effect.asVoid);
  const appUpdate = yield* HeliosAppUpdate.make;

  const readAll = Effect.gen(function* () {
    const rows = yield* sql<{ readonly data: string }>`SELECT data FROM helios_inbox_items`;
    return yield* Effect.forEach(rows, (row) => decodeItem(row.data));
  });

  const readLastScan = Effect.gen(function* () {
    const [row] = yield* sql<{
      readonly value: string;
    }>`SELECT value FROM helios_meta WHERE key = 'lastScan'`;
    return row === undefined ? null : yield* decodeScan(row.value);
  });

  const readJobs = Effect.gen(function* () {
    const rows = yield* sql<{
      readonly value: string;
    }>`SELECT value FROM helios_meta WHERE key LIKE 'job:%' ORDER BY key`;
    return yield* Effect.forEach(rows, (row) => decodeJob(row.value));
  });

  const readPriorities = Effect.gen(function* () {
    const [row] = yield* sql<{
      readonly value: string;
    }>`SELECT value FROM helios_meta WHERE key = 'priorities'`;
    return row === undefined ? null : yield* decodePriorities(row.value);
  });

  const readTodoistToday = Effect.gen(function* () {
    const [row] = yield* sql<{
      readonly value: string;
    }>`SELECT value FROM helios_meta WHERE key = 'todoistToday'`;
    return row === undefined ? undefined : yield* decodeTodoistSnapshot(row.value);
  });

  const write = (item: HeliosInboxItem) =>
    sql`INSERT INTO helios_inbox_items (id, state, updated_at, data)
        VALUES (${item.id}, ${item.state}, ${item.updatedAt}, ${JSON.stringify(item)})
        ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at,
          data = excluded.data`;

  const pendingItems = Effect.gen(function* () {
    const rows = yield* sql<{
      readonly detail: string | null;
      readonly threadId: string;
      readonly title: string;
      readonly question: number;
      readonly approval: number;
      readonly at: string;
    }>`
      SELECT t.thread_id AS "threadId", t.title, min(CASE WHEN r.kind = 'user_input' THEN
          json_extract(item.payload_json, '$.questions[0].question')
          ELSE coalesce(json_extract(item.payload_json, '$.prompt'), json_extract(item.payload_json, '$.reason'))
        END) AS detail,
        max(r.kind = 'user_input') AS question, max(r.kind <> 'user_input') AS approval,
        min(r.created_at) AS at
      FROM orchestration_v2_projection_runtime_requests r
      JOIN orchestration_v2_projection_threads t ON t.thread_id = r.thread_id
      LEFT JOIN orchestration_v2_projection_turn_items item ON item.thread_id = r.thread_id
        AND item.type IN ('user_input_request', 'approval_request')
        AND json_extract(item.payload_json, '$.requestId') = r.runtime_request_id
      WHERE r.status = 'pending' AND t.deleted_at IS NULL
        AND r.kind IN ('user_input', 'command', 'file-read', 'file-change', 'mcp-elicitation', 'permission')
      GROUP BY t.thread_id, t.title
      ORDER BY t.thread_id`;
    return rows.map((row): HeliosInboxItem => {
      const action = row.question
        ? row.approval
          ? "Answer the question and review the approval in the thread."
          : "Answer the question in the thread."
        : "Review the approval in the thread.";
      return {
        id: `helios:request:${row.threadId}`,
        source: "helios",
        externalId: row.threadId,
        title: row.title,
        action,
        summary: row.detail ?? action,
        tier: 1,
        who: null,
        quote: null,
        url: null,
        threadId: ThreadId.make(row.threadId),
        state: "open",
        snoozedUntil: null,
        at: row.at,
        firstSeenAt: row.at,
        updatedAt: row.at,
      };
    });
  });

  const create = Effect.fn("HeliosInbox.create")(
    function* (input: HeliosInboxCreateInput) {
      const at = DateTime.formatIso(yield* DateTime.now);
      const externalId = yield* random.uuidV4();
      const item: HeliosInboxItem = {
        ...input,
        url: input.url ?? null,
        id: `manual:${externalId}`,
        externalId,
        source: "manual",
        who: null,
        quote: null,
        tier: 2,
        at,
        firstSeenAt: at,
        updatedAt: at,
        state: "open",
        snoozedUntil: null,
        threadId: null,
      };
      yield* write(item);
      yield* notify;
      return item;
    },
    Effect.mapError(inboxError("Could not add the Inbox item.")),
  );

  // One open ask per thread: a newer ask from the same thread replaces it.
  const ask = Effect.fn("HeliosInbox.ask")(
    function* (input: HeliosTodoAskInput & { readonly threadId: ThreadId }) {
      const at = DateTime.formatIso(yield* DateTime.now);
      const { threadId, tier, risk, ...details } = input;
      const item: HeliosInboxItem = {
        ...details,
        id: `helios:ask:${threadId}`,
        source: "helios",
        externalId: threadId,
        who: null,
        quote: null,
        url: null,
        tier: tier ?? 1,
        risk: risk ?? null,
        at,
        firstSeenAt: at,
        updatedAt: at,
        state: "open",
        snoozedUntil: null,
        threadId,
      };
      yield* write(item);
      yield* notify;
      return item;
    },
    Effect.mapError(inboxError("Could not add the To-do item.")),
  );

  // Serge's own message in the thread (not one another thread sent) answers its ask.
  const resolveAnsweredAsks = Effect.gen(function* () {
    const now = DateTime.formatIso(yield* DateTime.now);
    const rows = yield* sql<{ readonly id: string }>`
      UPDATE helios_inbox_items
      SET state = 'resolved', updated_at = ${now},
        data = json_set(data, '$.state', 'resolved', '$.updatedAt', ${now})
      WHERE id GLOB 'helios:ask:*' AND state IN ('open', 'later')
        AND EXISTS (
          SELECT 1 FROM orchestration_v2_projection_messages m
          WHERE m.thread_id = json_extract(helios_inbox_items.data, '$.threadId')
            AND m.role = 'user'
            AND json_extract(m.payload_json, '$.senderThreadId') IS NULL
            AND m.created_at > json_extract(helios_inbox_items.data, '$.at'))
      RETURNING id`;
    return rows.length;
  });
  const pendingChanges = Stream.fromEffectSchedule(
    Effect.all([pendingItems, resolveAnsweredAsks]).pipe(
      Effect.map((state) => JSON.stringify(state)),
      Effect.orElseSucceed(() => ""),
    ),
    Schedule.spaced("2 seconds"),
  ).pipe(Stream.changes, Stream.as(undefined));

  const snapshot = Effect.fn("HeliosInbox.snapshot")(
    function* (input: HeliosInboxListInput) {
      yield* resolveAnsweredAsks;
      const now = DateTime.toEpochMillis(yield* DateTime.now);
      const items = (yield* readAll).map((item) =>
        item.state === "later" && item.snoozedUntil !== null && time(item.snoozedUntil) <= now
          ? { ...item, state: "open" as const, snoozedUntil: null }
          : item,
      );
      return {
        items: sortItems(
          input.includeClosed === true
            ? [...items, ...(yield* pendingItems)]
            : [...items.filter((item) => OPEN_STATES.has(item.state)), ...(yield* pendingItems)],
        ),
        lastScan: yield* readLastScan,
        jobs: yield* readJobs,
        priorities: yield* readPriorities,
        appUpdate: yield* appUpdate.pending,
      };
    },
    Effect.mapError(inboxError("Could not read the Helios inbox.")),
  );

  // A thread's first message never changes, so its tickets and sender are read once.
  const firstMessages = new Map<
    string,
    { readonly tickets: ReadonlyArray<string>; readonly sender: string | null }
  >();
  const threadFirstMessages = Effect.gen(function* () {
    const rows = yield* sql<{
      readonly threadId: string;
      readonly text: string | null;
      readonly sender: string | null;
    }>`
      SELECT thread_id AS "threadId", json_extract(payload_json, '$.text') AS text,
        json_extract(payload_json, '$.senderThreadId') AS sender, min(created_at) AS at
      FROM orchestration_v2_projection_messages
      WHERE role = 'user'
      GROUP BY thread_id
      ORDER BY at`;
    const tickets: Record<string, ReadonlyArray<string>> = {};
    // The thread whose agent started this one (t3_thread_launch, create_threads) sent its first message.
    const parents: Record<string, string> = {};
    // A relaunch repeats an earlier thread's brief; its parent is that thread's, not the relauncher.
    const briefs = new Map<string, string | null>();
    for (const row of rows) {
      let first = firstMessages.get(row.threadId);
      if (first === undefined) {
        const brief = row.text !== null && row.text.length >= 200 ? row.text : null;
        const sender =
          brief !== null && briefs.has(brief)
            ? briefs.get(brief)!
            : (row.sender ?? startedFromThread(row.text));
        first = { tickets: ticketIds(row.text), sender };
        firstMessages.set(row.threadId, first);
      }
      if (row.text !== null && row.text.length >= 200 && !briefs.has(row.text))
        briefs.set(row.text, first.sender);
      if (first.tickets.length > 0) tickets[row.threadId] = first.tickets;
      if (first.sender !== null && first.sender !== row.threadId)
        parents[row.threadId] = first.sender;
    }
    return { tickets, parents };
  }).pipe(
    Effect.orElseSucceed(() => ({
      tickets: {} as Record<string, ReadonlyArray<string>>,
      parents: {} as Record<string, string>,
    })),
  );
  const resumedThreads = Effect.gen(function* () {
    const rows = yield* sql<{ readonly threadId: string; readonly requestedAt: string }>`
      SELECT run.thread_id AS "threadId", run.requested_at AS "requestedAt"
      FROM orchestration_v2_projection_runs AS run
      WHERE run.ordinal = (
          SELECT max(latest.ordinal) FROM orchestration_v2_projection_runs AS latest
          WHERE latest.thread_id = run.thread_id)
        AND json_extract(run.payload_json, '$.restartContinuationOfRunId') IS NOT NULL`;
    return Object.fromEntries(rows.map((row) => [row.threadId, row.requestedAt]));
  }).pipe(Effect.orElseSucceed((): Record<string, string> => ({})));
  // Resumes start on their own shortly after a restart, so live views watch for a changed set.
  const resumedChanges = Stream.fromEffectSchedule(
    resumedThreads.pipe(Effect.map((resumed) => JSON.stringify(resumed))),
    Schedule.spaced("15 seconds"),
  ).pipe(Stream.changes, Stream.drop(1), Stream.as(undefined));
  const backgroundThreads = Effect.gen(function* () {
    const rows = yield* sql<{ readonly threadId: string; readonly kind: "scheduled" | "imported" }>`
      SELECT thread_id AS "threadId", 'scheduled' AS kind
      FROM orchestration_v2_command_receipts
      WHERE command_id GLOB 'scheduled-task:*'
        AND command_type = 'thread.create' AND status = 'accepted'
      UNION
      SELECT thread_id AS "threadId", 'scheduled' AS kind
      FROM scheduled_tasks
      WHERE thread_id IS NOT NULL
      UNION
      SELECT thread_id AS "threadId", 'imported' AS kind
      FROM helios_thread_sources
      ORDER BY "threadId", kind`;
    return {
      scheduledThreadIds: rows.filter((row) => row.kind === "scheduled").map((row) => row.threadId),
      importedThreadIds: rows.filter((row) => row.kind === "imported").map((row) => row.threadId),
    };
  }).pipe(Effect.orElseSucceed(() => ({ scheduledThreadIds: [], importedThreadIds: [] })));
  const backgroundThreadChanges = Stream.fromEffectSchedule(
    backgroundThreads,
    Schedule.spaced("15 seconds"),
  ).pipe(
    Stream.map((ids) => JSON.stringify(ids)),
    Stream.changes,
    Stream.drop(1),
    Stream.as(undefined),
  );

  const threadPreviews = Effect.gen(function* () {
    const rows = yield* sql<{ readonly threadId: string; readonly text: string | null }>`
      SELECT thread.thread_id AS "threadId", (
        SELECT substr(json_extract(message.payload_json, '$.text'), 1, 512)
        FROM orchestration_v2_projection_messages AS message
        WHERE message.thread_id = thread.thread_id
          AND message.role IN ('user', 'assistant') AND message.streaming = 0
          AND trim(json_extract(message.payload_json, '$.text'), char(9, 10, 13, 32)) <> ''
        ORDER BY message.created_at DESC, message.message_id DESC
        LIMIT 1
      ) AS text
      FROM orchestration_v2_projection_threads AS thread
      WHERE thread.deleted_at IS NULL AND thread.archived_at IS NULL
      ORDER BY thread.thread_id`;
    const previews: Record<string, string> = Object.create(null);
    for (const { threadId, text } of rows) {
      if (text === null) continue;
      const line = text
        .split("\n")
        .map((part) => part.trim())
        .find((part) => part.length > 0 && !/^(?:```|~~~|<)/.test(part));
      if (line === undefined) continue;
      const plain = line
        .replace(/^(?:#{1,6}|>|[-*+]|\d+\.)\s+/, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/(`|\*\*|__)(.+?)\1/g, "$2")
        .replace(/\s+/g, " ")
        .trim();
      const characters = Array.from(plain);
      if (plain.length > 0) {
        previews[threadId] =
          characters.length <= 150 ? plain : `${characters.slice(0, 149).join("").trimEnd()}…`;
      }
    }
    return previews;
  }).pipe(Effect.orElseSucceed((): Record<string, string> => ({})));

  const previewChanges = Stream.fromEffectSchedule(
    threadPreviews,
    Schedule.spaced("15 seconds"),
  ).pipe(
    Stream.map((previews) => JSON.stringify(previews)),
    Stream.changes,
    Stream.drop(1),
    Stream.as(undefined),
  );

  const liveSnapshot = (input: HeliosInboxLiveInput) =>
    Effect.all([
      snapshot(input),
      threadFirstMessages,
      resumedThreads,
      backgroundThreads,
      input.includeThreadPreviews ? threadPreviews : Effect.undefined,
    ]).pipe(
      Effect.map(([inbox, first, resumed, background, previews]) => ({
        ...inbox,
        threadTickets: first.tickets,
        threadParents: first.parents,
        resumedThreads: resumed,
        ...(previews === undefined ? {} : { threadPreviews: previews }),
        ...background,
      })),
    );

  const subscribe = (input: HeliosInboxLiveInput) =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe before reading so a change between the two is not lost.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(liveSnapshot(input)),
          Stream.mergeAll(
            [
              Stream.fromSubscription(subscription),
              appUpdate.changes,
              resumedChanges,
              backgroundThreadChanges,
              pendingChanges,
              ...(input.includeThreadPreviews ? [previewChanges] : []),
            ],
            {
              concurrency: "unbounded",
            },
          ).pipe(Stream.mapEffect(() => liveSnapshot(input))),
        );
      }),
    );

  const sync = Effect.fn("HeliosInbox.sync")(
    function* (input: HeliosInboxSyncInput, options?: { readonly todoist?: true }) {
      const now = DateTime.formatIso(yield* DateTime.now);
      const result = yield* sql.withTransaction(
        Effect.gen(function* () {
          const existing = new Map((yield* readAll).map((item) => [item.id, item]));
          const scanned = new Set(
            input.sources.filter((source) => source.ok).map((source) => source.source),
          );
          const seen = new Set<string>();
          let added = 0;
          let updated = 0;
          let resolved = 0;
          for (const incoming of input.items) {
            if (incoming.source === "manual" || incoming.source === "helios") continue;
            if (seen.has(`${incoming.source}:${incoming.externalId}`)) continue;
            const id = `${incoming.source}:${incoming.externalId}`;
            seen.add(id);
            const previous = existing.get(id);
            if (previous === undefined) {
              added += 1;
              yield* write({
                id,
                ...incoming,
                state: "open",
                snoozedUntil: null,
                threadId: null,
                firstSeenAt: now,
                updatedAt: now,
              });
              continue;
            }
            const closedByUser = previous.state === "done" || previous.state === "dismissed";
            const newerActivity = time(incoming.at) > time(previous.at);
            const state: HeliosInboxState =
              previous.state === "resolved" || (closedByUser && newerActivity)
                ? "open"
                : previous.state;
            const next = { ...previous, ...incoming, id, state, updatedAt: now };
            if (
              state !== previous.state ||
              incoming.title !== previous.title ||
              incoming.tier !== previous.tier ||
              incoming.risk !== previous.risk ||
              incoming.who !== previous.who ||
              incoming.quote !== previous.quote ||
              incoming.url !== previous.url ||
              incoming.summary !== previous.summary ||
              incoming.action !== previous.action ||
              incoming.decision !== previous.decision ||
              incoming.mailMessageId !== previous.mailMessageId ||
              !sameSuggestions(incoming.suggestions, previous.suggestions) ||
              newerActivity
            ) {
              updated += 1;
              yield* write(next);
            }
          }
          for (const item of existing.values()) {
            if (
              item.source !== "manual" &&
              OPEN_STATES.has(item.state) &&
              scanned.has(item.source) &&
              !seen.has(item.id)
            ) {
              resolved += 1;
              yield* write({ ...item, state: "resolved", updatedAt: now });
            }
          }
          const cutoff = DateTime.formatIso(
            DateTime.subtract(yield* DateTime.now, { days: CLOSED_RETENTION_DAYS }),
          );
          yield* sql`DELETE FROM helios_inbox_items
          WHERE state IN ('done', 'dismissed', 'resolved') AND updated_at < ${cutoff}
            AND (state = 'resolved' OR json_extract(data, '$.source') <> 'todoist')`;
          // A sync that scanned nothing (autopilot adding its own items) is not a refresh.
          if (input.sources.length > 0 && !options?.todoist) {
            const scan = yield* encodeScan({
              at: now,
              sources: input.sources,
              note: input.note ?? null,
            });
            yield* sql`INSERT INTO helios_meta (key, value) VALUES ('lastScan', ${scan})
              ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
          }
          const [row] = yield* sql<{ readonly open: number }>`
          SELECT COUNT(*) AS open FROM helios_inbox_items WHERE state = 'open'`;
          return { added, updated, resolved, open: row?.open ?? 0 };
        }),
      );
      if (!options?.todoist) yield* notify;
      return result;
    },
    Effect.mapError(inboxError("Could not sync the Helios inbox.")),
  );

  const todoistInboxItem = (task: HeliosTodoistSyncInput["tasks"][number]) => ({
    source: "todoist" as const,
    externalId: `${task.id}:${task.dueDate}`,
    title: task.title,
    url: task.url,
    who: null,
    quote: null,
    tier: 4 - task.priority,
    // Preserve the occurrence and the user's decision across reruns and time changes.
    at: `${task.dueDate}T00:00:00Z`,
  });

  const saveTodoistWatermark = Effect.fn("HeliosInbox.saveTodoistWatermark")(function* (
    date: string,
  ) {
    const value = yield* encodeTodoistSnapshot({ date, tasks: [] });
    yield* sql`INSERT INTO helios_meta (key, value) VALUES ('todoistToday', ${value})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
  });

  const syncTodoist = Effect.fn("HeliosInbox.syncTodoist")(
    function* (input: HeliosTodoistSyncInput) {
      const tasks = [...new Map(input.tasks.map((task) => [task.id, task])).values()].sort(
        (a, b) =>
          b.priority - a.priority || a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id),
      );
      const result = yield* sql.withTransaction(
        Effect.gen(function* () {
          const current = yield* readTodoistToday;
          if (current !== undefined && current.date > input.date) {
            return yield* new HeliosInboxError({
              message: "Todoist sync date is older than the saved date.",
            });
          }
          const result = yield* sync(
            {
              sources: [{ source: "todoist", ok: true }],
              items: tasks.filter((task) => task.dueDate <= input.date).map(todoistInboxItem),
            },
            { todoist: true },
          );
          yield* saveTodoistWatermark(input.date);
          return result;
        }),
      );
      yield* notify;
      return result;
    },
    Effect.mapError(inboxError("Could not reconcile Todoist tasks.")),
  );

  const update = Effect.fn("HeliosInbox.update")(
    function* (input: HeliosInboxUpdateInput) {
      const now = DateTime.formatIso(yield* DateTime.now);
      const ids = new Set(input.ids);
      const count = yield* sql.withTransaction(
        Effect.gen(function* () {
          let changed = 0;
          for (const item of yield* readAll) {
            if (!ids.has(item.id)) continue;
            changed += 1;
            yield* write({
              ...item,
              state: input.state,
              snoozedUntil:
                input.state === "later" ? (input.snoozedUntil ?? item.snoozedUntil) : null,
              threadId: input.threadId === undefined ? item.threadId : input.threadId,
              updatedAt: now,
            });
          }
          return changed;
        }),
      );
      yield* notify;
      return { updated: count };
    },
    Effect.mapError(inboxError("Could not update the Helios inbox.")),
  );

  const reportJob = Effect.fn("HeliosInbox.reportJob")(
    function* (input: HeliosJobReportInput) {
      const report = yield* encodeJob({
        ...input,
        at: DateTime.formatIso(yield* DateTime.now),
      });
      yield* sql`INSERT INTO helios_meta (key, value) VALUES (${`job:${input.job}`}, ${report})
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
      yield* notify;
    },
    Effect.mapError(inboxError("Could not save the job report.")),
  );

  const setPriorities = Effect.fn("HeliosInbox.setPriorities")(
    function* (input: HeliosPrioritiesSetInput) {
      const priorities = {
        date: input.date,
        setAt: DateTime.formatIso(yield* DateTime.now),
        items: input.items,
      };
      const value = yield* encodePriorities(priorities);
      yield* sql`INSERT INTO helios_meta (key, value) VALUES ('priorities', ${value})
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
      yield* notify;
      return priorities;
    },
    Effect.mapError(inboxError("Could not save today's priorities.")),
  );

  yield* sql.withTransaction(
    Effect.gen(function* () {
      const legacy = yield* readTodoistToday;
      if (!legacy?.tasks.length) return;
      yield* sync({ items: legacy.tasks.map(todoistInboxItem), sources: [] }, { todoist: true });
      yield* saveTodoistWatermark(legacy.date);
    }),
  );

  return HeliosInbox.of({
    ask,
    create,
    snapshot,
    subscribe,
    sync,
    syncTodoist,
    update,
    reportJob,
    setPriorities,
    applyAppUpdate: appUpdate.apply,
  });
});

export const layer = Layer.effect(HeliosInbox, make).pipe(
  Layer.provide(SecureRandom.layerWebCrypto),
);
