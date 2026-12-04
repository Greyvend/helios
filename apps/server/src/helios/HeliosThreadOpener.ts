// Every Claude Code session on this Mac gets a Helios thread holding its whole transcript, and the
// thread keeps following the session until someone continues it in Helios.
import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_BY_PROVIDER,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  EventId,
  HeliosInboxError,
  HeliosInboxItem,
  type HeliosInboxOpenInput,
  type HeliosInboxOpenResult,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2TurnItem,
  ProviderDriverKind,
  ProviderInstanceId,
  CommandId,
  ThreadId,
  withoutTicketIds,
} from "@t3tools/contracts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ThreadCommandExecutor from "../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadImportService from "../orchestration-v2/ThreadImportService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as Transcript from "./claudeTranscript.ts";
import * as HeliosInbox from "./HeliosInbox.ts";

const CLAUDE = ProviderInstanceId.make("claudeAgent");
const SESSION_ID = /^local_[A-Za-z0-9-]{1,100}$/;
const CLI_SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TRANSCRIPT_FILES = 50;
const EVENTS_PER_WRITE = 500;
// Replaced by an allocated id when written: a slot's later revisions need ids of their own.
const PENDING_EVENT_ID = EventId.make("helios-transcript:pending");
const SETTLED_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

const SessionFile = Schema.Struct({
  cliSessionId: Schema.String,
  cwd: Schema.String,
  title: Schema.optional(Schema.String),
  titleSource: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
  isArchived: Schema.optional(Schema.Boolean),
  lastActivityAt: Schema.optional(Schema.Number),
  scheduledTaskId: Schema.optional(Schema.String),
  scheduledRunContinued: Schema.optional(Schema.Boolean),
});
type SessionFile = typeof SessionFile.Type;
/** A scheduled task's runs share one thread, showing the newest; a run someone continued is its own. */
const sourceOf = (session: SessionFile) =>
  session.scheduledTaskId !== undefined && session.scheduledRunContinued !== true
    ? `scheduled:${session.scheduledTaskId}`
    : session.cliSessionId;
const decodeSession = Schema.decodeUnknownEffect(Schema.fromJsonString(SessionFile));
const isInboxError = Schema.is(HeliosInboxError);
const decodeItem = Schema.decodeUnknownEffect(Schema.fromJsonString(HeliosInboxItem));

export class HeliosThreadOpener extends Context.Service<
  HeliosThreadOpener,
  {
    readonly open: (
      input: HeliosInboxOpenInput,
    ) => Effect.Effect<HeliosInboxOpenResult, HeliosInboxError>;
    /** One pass over every session; also runs on its own every 30 seconds. */
    readonly syncSessions: Effect.Effect<void>;
  }
>()("t3/helios/HeliosThreadOpener") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const inbox = yield* HeliosInbox.HeliosInbox;
  const imports = yield* ThreadImportService.ThreadImportService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const sink = yield* EventSink.EventSinkV2;
  const ids = yield* IdAllocator.IdAllocatorV2;
  const locks = yield* ThreadCommandExecutor.ThreadCommandExecutor;
  const projects = yield* ProjectService.ProjectService;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const sessionsDir = path.join(home, "Library/Application Support/Claude/claude-code-sessions");
  const transcriptsDir = path.join(home, ".claude/projects");
  yield* sql`
    CREATE TABLE IF NOT EXISTS helios_thread_sources (
      session_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL
    )
  `;
  const sessionFiles = new Map<string, { readonly key: string; readonly session: SessionFile }>();
  const earlierSegments = new Map<
    string,
    {
      readonly key: string;
      readonly segment: ReturnType<typeof Transcript.liveSegment>;
      readonly named: ReadonlySet<string>;
    }
  >();

  const children = (dir: string) =>
    fs.readDirectory(dir).pipe(
      Effect.map((names) => names.map((name) => path.join(dir, name))),
      Effect.orElseSucceed((): ReadonlyArray<string> => []),
    );

  const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));

  /** Every session file, read again only when it changes. */
  const readSessions = Effect.fn("HeliosThreadOpener.readSessions")(function* () {
    const accounts = (yield* Effect.forEach(yield* children(sessionsDir), children)).flat();
    const files = (yield* Effect.forEach(accounts, children))
      .flat()
      .filter((file) => file.endsWith(".json") && SESSION_ID.test(path.basename(file, ".json")));
    const sessions: Array<{ readonly id: string; readonly session: SessionFile }> = [];
    for (const file of files) {
      const key = yield* fingerprint(file).pipe(Effect.orElseSucceed(() => null));
      if (key === null) continue;
      let cached = sessionFiles.get(file);
      if (cached?.key !== key) {
        const session = yield* fs.readFileString(file).pipe(
          Effect.flatMap(decodeSession),
          Effect.orElseSucceed(() => null),
        );
        if (session === null) continue;
        cached = { key, session };
        sessionFiles.set(file, cached);
      }
      sessions.push({ id: path.basename(file, ".json"), session: cached.session });
    }
    return sessions;
  });

  /** Each transcript file by its session id. */
  const transcriptFiles = Effect.fn("HeliosThreadOpener.transcriptFiles")(function* () {
    const byId = new Map<string, string>();
    for (const dir of yield* children(transcriptsDir)) {
      for (const file of yield* children(dir)) {
        const name = path.basename(file, ".jsonl");
        if (file.endsWith(".jsonl") && CLI_SESSION_ID.test(name)) byId.set(name, file);
      }
    }
    return byId;
  });

  const fingerprint = (file: string) =>
    fs
      .stat(file)
      .pipe(
        Effect.map(
          (stat) =>
            `${file}:${stat.size}:${Option.match(stat.mtime, { onNone: () => 0, onSome: (at) => at.getTime() })}`,
        ),
      );

  /** The earlier file holding `uuid`, among the files `file` names (a compaction names its source). */
  const earlierFile = Effect.fn("HeliosThreadOpener.earlierFile")(function* (
    file: string,
    named: ReadonlySet<string>,
    uuid: string,
  ) {
    for (const sessionId of named) {
      const candidate = path.join(path.dirname(file), `${sessionId}.jsonl`);
      if (candidate === file || !(yield* exists(candidate))) continue;
      const text = yield* fs.readFileString(candidate);
      if (text.includes(`"uuid":"${uuid}"`)) return candidate;
    }
    return null;
  });

  /** Every record on the session's branch, oldest first, across the files it continued from. */
  const sessionRecords = Effect.fn("HeliosThreadOpener.sessionRecords")(function* (
    transcriptPath: string,
  ) {
    const contents = yield* fs.readFileString(transcriptPath);
    let segment = Transcript.liveSegment(Transcript.parseTranscript(contents));
    let named = Transcript.namedTranscripts(contents);
    const segments = [segment.records];
    let file = transcriptPath;
    for (let hop = 1; hop < MAX_TRANSCRIPT_FILES && segment.continuesFrom !== null; hop++) {
      const tail = segment.continuesFrom;
      const earlier = yield* earlierFile(file, named, tail);
      if (earlier === null) break;
      const key = yield* fingerprint(earlier);
      let cached = earlierSegments.get(`${earlier}:${tail}`);
      if (cached?.key !== key) {
        const text = yield* fs.readFileString(earlier);
        cached = {
          key,
          segment: Transcript.liveSegment(Transcript.parseTranscript(text), tail),
          named: Transcript.namedTranscripts(text),
        };
        earlierSegments.set(`${earlier}:${tail}`, cached);
      }
      segment = cached.segment;
      named = cached.named;
      segments.unshift(segment.records);
      file = earlier;
    }
    const seen = new Set<unknown>();
    // A continued session copies the records its compaction kept; they belong before it.
    return segments.flat().filter((record) => {
      const uuid = record.uuid;
      if (seen.has(uuid)) return false;
      seen.add(uuid);
      return true;
    });
  });

  /**
   * Writes the session's history into its thread, changing only what differs. A thread someone
   * continued in Helios has runs of its own and is left alone.
   */
  const sync = Effect.fn("HeliosThreadOpener.sync")(function* (
    threadId: ThreadId,
    transcriptPath: string,
  ) {
    const history = Transcript.historyItems(
      threadId,
      Transcript.historyEntries(yield* sessionRecords(transcriptPath)),
    );
    yield* locks.withLock(
      threadId,
      Effect.gen(function* () {
        const records = yield* threads.getThreadRecords(threadId, ["turnItems", "runs"]);
        if (
          records.thread.deletedAt !== null ||
          records.thread.historyOrigin !== "v1_import" ||
          records.runs.length > 0
        ) {
          return;
        }
        const shown = new Map(
          records.turnItems.map((item) => [item.id, Transcript.itemSignature(item)]),
        );
        const filled = new Set(history.map(({ item }) => item.id));
        const withdrawn = records.turnItems.flatMap((item) => {
          if (filled.has(item.id) || !Transcript.isHistorySlot(threadId, item)) return [];
          const slot = Transcript.withdrawnSlot(item);
          return slot === null ? [] : [slot];
        });
        const timeOf = (item: OrchestrationV2TurnItem) =>
          item.updatedAt ?? item.startedAt ?? records.thread.createdAt;
        // The last event written dates the thread: no event may be newer than the session.
        const times = history.map(({ item }) => timeOf(item));
        const latest = times.length === 0 ? null : times.reduce((a, b) => DateTime.max(a, b));
        const events = [...history, ...withdrawn].flatMap(
          ({ item, message }): Array<OrchestrationV2DomainEvent> => {
            if (shown.get(item.id) === Transcript.itemSignature(item)) return [];
            const occurredAt = latest === null ? timeOf(item) : DateTime.min(timeOf(item), latest);
            return [
              ...(message === null
                ? []
                : [
                    {
                      id: PENDING_EVENT_ID,
                      type: "message.updated" as const,
                      threadId,
                      occurredAt,
                      payload: message,
                    },
                  ]),
              {
                id: PENDING_EVENT_ID,
                type: "turn-item.updated" as const,
                threadId,
                occurredAt,
                payload: item,
              },
            ];
          },
        );
        events.sort(
          (a, b) => DateTime.toEpochMillis(a.occurredAt) - DateTime.toEpochMillis(b.occurredAt),
        );
        for (let start = 0; start < events.length; start += EVENTS_PER_WRITE) {
          const batch = events.slice(start, start + EVENTS_PER_WRITE);
          yield* sink.write({
            events: yield* Effect.forEach(batch, (event) =>
              Effect.map(ids.allocate.event({ threadId }), (id) => ({ ...event, id })),
            ),
          });
        }
      }),
    );
  });

  /** The project holding `cwd`, nearest first; else the one the orchestrator works in. */
  const projectFor = Effect.fn("HeliosThreadOpener.projectFor")(function* (cwd: string) {
    const live = (yield* projects.snapshot).projects.filter(
      (project) => project.deletedAt === null,
    );
    const containing = live
      .filter(
        (project) => cwd === project.workspaceRoot || cwd.startsWith(`${project.workspaceRoot}/`),
      )
      .toSorted((a, b) => b.workspaceRoot.length - a.workspaceRoot.length);
    return (
      containing[0] ??
      live.find((project) => project.workspaceRoot.endsWith("/work-os/helios")) ??
      live[0] ??
      null
    );
  });

  /**
   * Imports the session once and brings its thread up to the transcript. Sessions idle for two
   * weeks start settled.
   */
  const follow = Effect.fn("HeliosThreadOpener.follow")(function* (
    session: SessionFile,
    transcriptPath: string,
    linked: ThreadId | null,
  ) {
    const from = yield* fingerprint(transcriptPath);
    const known = yield* sql<{ readonly thread_id: string; readonly fingerprint: string }>`
      SELECT thread_id, fingerprint FROM helios_thread_sources
      WHERE session_id = ${sourceOf(session)}`;
    if (known[0]?.fingerprint === from) return ThreadId.make(known[0].thread_id);
    // A thread opened from the inbox before this session was followed stays its thread.
    const adopted = known[0] === undefined ? linked : ThreadId.make(known[0].thread_id);
    const threadId = adopted ?? (yield* importSession(session));
    yield* sync(threadId, transcriptPath);
    yield* sql`
      INSERT INTO helios_thread_sources (session_id, thread_id, fingerprint)
      VALUES (${sourceOf(session)}, ${threadId}, ${from})
      ON CONFLICT (session_id) DO UPDATE SET
        thread_id = excluded.thread_id,
        fingerprint = excluded.fingerprint`;
    return threadId;
  });

  /** Creates the session's thread once; sessions idle for two weeks start settled. */
  const importSession = Effect.fn("HeliosThreadOpener.importSession")(function* (
    session: SessionFile,
  ) {
    const project = yield* projectFor(session.cwd);
    if (project === null) {
      return yield* new HeliosInboxError({ message: "Add a project before opening threads." });
    }
    const inProject = session.cwd !== project.workspaceRoot && session.cwd !== home;
    const imported = yield* imports.importThread({
      source: {
        environmentId: yield* environment.getEnvironmentId,
        threadId: ThreadId.make(sourceOf(session)),
        handoffId: "helios-open",
      },
      projectId: project.id,
      // A generated title leaves its ticket to the row's link; a typed or tool-set one stays.
      title:
        (session.titleSource === "auto" ? withoutTicketIds : (title: string) => title)(
          session.title?.trim().slice(0, 512) ?? "",
        ) || "Untitled session",
      modelSelection: {
        instanceId: CLAUDE,
        model:
          session.model ??
          DEFAULT_MODEL_BY_PROVIDER[ProviderDriverKind.make("claudeAgent")] ??
          DEFAULT_MODEL,
      },
      ...(inProject ? { worktreePath: session.cwd } : {}),
      messages: [],
      runtimeMode: DEFAULT_RUNTIME_MODE,
      interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
      linkOrigin: undefined,
    });
    const now = yield* Clock.currentTimeMillis;
    const lastActivity = session.lastActivityAt ?? now;
    if (imported.created && now - lastActivity > SETTLED_AFTER_MS) {
      yield* threads.dispatch({
        type: "thread.settle",
        commandId: CommandId.make(`helios:settle-import:${imported.threadId}`),
        threadId: imported.threadId,
        settledAt: DateTime.makeUnsafe(lastActivity),
      });
    }
    return imported.threadId;
  });

  const open = Effect.fn("HeliosThreadOpener.open")(
    function* (input: HeliosInboxOpenInput) {
      const rows = yield* sql<{ readonly data: string }>`
        SELECT data FROM helios_inbox_items WHERE id = ${input.id}`;
      const item = rows[0] === undefined ? null : yield* decodeItem(rows[0].data);
      if (item === null) return yield* new HeliosInboxError({ message: "That item is gone." });
      if (item.threadId !== null) return { threadId: item.threadId };
      if (item.source !== "claude" || !SESSION_ID.test(item.externalId)) {
        return yield* new HeliosInboxError({ message: "This item has no thread to open." });
      }
      const found = (yield* readSessions()).find((entry) => entry.id === item.externalId);
      if (found === undefined) {
        return yield* new HeliosInboxError({ message: "The session for this item is gone." });
      }
      const transcriptPath = (yield* transcriptFiles()).get(found.session.cliSessionId);
      if (transcriptPath === undefined) {
        return yield* new HeliosInboxError({ message: "The session has no transcript yet." });
      }
      const threadId = yield* follow(found.session, transcriptPath, null);
      yield* inbox.update({ ids: [item.id], state: item.state, threadId });
      return { threadId };
    },
    Effect.mapError((cause) =>
      isInboxError(cause)
        ? cause
        : new HeliosInboxError({ message: "Could not open this thread.", cause }),
    ),
  );

  /** Follows every live session, newest first, and links the inbox items that name one. */
  const syncSessions = Effect.gen(function* () {
    const transcripts = yield* transcriptFiles();
    const newest = new Map<string, { readonly id: string; readonly session: SessionFile }>();
    for (const entry of yield* readSessions()) {
      if (entry.session.isArchived === true || !transcripts.has(entry.session.cliSessionId)) {
        continue;
      }
      const source = sourceOf(entry.session);
      const seen = newest.get(source);
      if (
        seen === undefined ||
        (seen.session.lastActivityAt ?? 0) < (entry.session.lastActivityAt ?? 0)
      ) {
        newest.set(source, entry);
      }
    }
    // An archived thread is finished with, from any surface, so the item that asked for it is too.
    // Helios archives by settling, so a settled thread counts as archived.
    const archived = yield* sql<{ readonly id: string }>`
      SELECT item.id AS id FROM helios_inbox_items AS item
      JOIN orchestration_v2_projection_threads AS thread
        ON thread.thread_id = json_extract(item.data, '$.threadId')
      WHERE (thread.archived_at IS NOT NULL
          OR json_extract(thread.payload_json, '$.settledOverride') = 'settled'
          OR (json_extract(thread.payload_json, '$.settledAt') IS NOT NULL
            AND COALESCE(json_extract(thread.payload_json, '$.settledOverride'), '') != 'active'))
        AND item.state IN ('open', 'later')`;
    if (archived.length > 0) {
      yield* inbox.update({ ids: archived.map((row) => row.id), state: "done" });
    }
    const items = new Map<string, HeliosInboxItem>();
    const rows = yield* sql<{ readonly data: string }>`
      SELECT data FROM helios_inbox_items WHERE json_extract(data, '$.source') = 'claude'`;
    for (const row of rows) {
      const item = yield* decodeItem(row.data);
      items.set(item.externalId, item);
      if (item.threadId === null || item.state !== "open") continue;
      // Answered in Helios: the session no longer waits on you.
      const { runs } = yield* threads.getThreadRecords(item.threadId, ["runs"]);
      if (runs.length > 0) yield* inbox.update({ ids: [item.id], state: "done" });
    }
    const order = [...newest.values()].toSorted(
      (a, b) => (b.session.lastActivityAt ?? 0) - (a.session.lastActivityAt ?? 0),
    );
    for (const { id, session } of order) {
      const transcriptPath = transcripts.get(session.cliSessionId);
      if (transcriptPath === undefined) continue;
      yield* Effect.gen(function* () {
        const item = items.get(id);
        const threadId = yield* follow(session, transcriptPath, item?.threadId ?? null);
        if (item !== undefined && item.threadId === null) {
          yield* inbox.update({ ids: [item.id], state: item.state, threadId });
        }
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("helios.session-import.failed", { session: id, cause }),
        ),
      );
    }
  }).pipe(
    Effect.catchCause((cause) => Effect.logWarning("helios.session-import.failed", { cause })),
  );
  yield* syncSessions.pipe(
    Effect.repeat(Schedule.spaced("30 seconds")),
    Effect.delay("10 seconds"),
    Effect.forkScoped,
  );

  return HeliosThreadOpener.of({ open, syncSessions });
});

export const layer = Layer.effect(HeliosThreadOpener, make);
