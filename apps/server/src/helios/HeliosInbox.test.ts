import * as NodeServices from "@effect/platform-node/NodeServices";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as McpToolAccess from "../mcp/McpToolAccess.ts";
import { liveThreadsLayer } from "../mcp/McpToolAccess.testkit.ts";
import * as HeliosHandlers from "../mcp/toolkits/helios/handlers.ts";
import { HeliosToolkit } from "../mcp/toolkits/helios/tools.ts";
import * as PeerForwarding from "../peer/PeerForwarding.ts";
import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  ProviderInstanceId,
  ThreadId,
  heliosMailMessageUrl,
  isHeliosMailMessageUrl,
  type HeliosInboxSyncInput,
  type HeliosInboxItem,
} from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Fiber from "effect/Fiber";
import * as Effect from "effect/Effect";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerConfig from "../config.ts";
import * as HeliosInbox from "./HeliosInbox.ts";

const slack = (externalId: string, at = "2026-12-01T10:00:00Z") => ({
  source: "slack" as const,
  externalId,
  title: `Reply to ${externalId}`,
  who: "Kirill",
  quote: null,
  url: null,
  tier: 1,
  at,
});

const scan = (items: HeliosInboxSyncInput["items"], ok = true): HeliosInboxSyncInput => ({
  items,
  sources: [{ source: "slack", ok }],
});

const layer = HeliosInbox.layer.pipe(
  Layer.provideMerge(SqlitePersistence.layerMemory),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "helios-inbox-" })),
  Layer.provideMerge(NodeServices.layer),
);

it.layer(layer)("HeliosInbox", (it) => {
  it.effect("keeps a manually created item after a source scan and persists its details", () =>
    Effect.gen(function* () {
      const inbox = yield* HeliosInbox.HeliosInbox;
      const item = yield* inbox.create({
        title: "Review the quote",
        summary: "The supplier sent a revision.",
        action: "Compare prices",
        decision: "Accept the revision?",
        suggestions: ["Ask for a breakdown"],
        url: "https://example.com/quote",
      });
      const sql = yield* SqlClient.SqlClient;
      const [row] = yield* sql<{
        data: string;
      }>`SELECT data FROM helios_inbox_items WHERE id = ${item.id}`;
      expect(JSON.parse(row!.data)).toEqual(item);
      yield* inbox.sync({ items: [], sources: [{ source: "manual", ok: true }] });
      expect((yield* inbox.snapshot({})).items).toEqual([item]);
      yield* inbox.update({ ids: [item.id], state: "done" });
      expect((yield* inbox.snapshot({})).items).toEqual([]);
    }),
  );

  it.effect(
    "groups outstanding requests by thread and removes the entry only when all are handled",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const at = "2026-12-01T10:00:00Z";
        // The Inbox must not depend on the displayed run status or thread archive state.
        yield* sql`INSERT INTO orchestration_v2_projection_threads
        (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, archived_at, payload_json)
        VALUES ('work', 'project', 'Release checks', 'codex', 'auto', 'default', ${at}, ${at}, ${at}, '{"status":"failed"}')`;
        for (const kind of ["user_input", "command", "dynamic_tool_call"]) {
          yield* sql`INSERT INTO orchestration_v2_projection_runtime_requests
          (runtime_request_id, thread_id, node_id, kind, status, created_at, payload_json)
          VALUES (${kind}, 'work', 'node', ${kind}, 'pending', ${at}, '{}')`;
        }
        const inbox = yield* HeliosInbox.HeliosInbox;
        const first = yield* Deferred.make<ReadonlyArray<HeliosInboxItem>>();
        const subscription = yield* inbox.subscribe({}).pipe(
          Stream.tap((snapshot) => Deferred.succeed(first, snapshot.items)),
          Stream.filter((snapshot) => snapshot.items.length === 0),
          Stream.runHead,
          Effect.forkScoped,
        );
        const items = yield* Deferred.await(first);
        const [item] = items;
        expect(items).toHaveLength(1);
        expect(item).toMatchObject({ threadId: "work", source: "helios", title: "Release checks" });
        yield* sql`UPDATE orchestration_v2_projection_runtime_requests SET status = 'resolved' WHERE kind = 'user_input'`;
        expect((yield* inbox.snapshot({})).items).toMatchObject([
          { id: item!.id, action: "Review the approval in the thread." },
        ]);
        yield* sql`UPDATE orchestration_v2_projection_runtime_requests SET status = 'resolved' WHERE kind = 'command'`;
        expect((yield* inbox.snapshot({})).items).toEqual([]);
        yield* TestClock.adjust("2 seconds");
        expect(yield* Fiber.join(subscription)).toMatchObject({
          _tag: "Some",
          value: { items: [] },
        });
      }),
  );

  it.effect("preserves structured mail details and a real default-handler message link", () =>
    Effect.gen(function* () {
      const inbox = yield* HeliosInbox.HeliosInbox;
      const mail = {
        ...slack("envelope"),
        source: "gmail" as const,
        mailMessageId: "<actual+tag@example.com>",
        url: "https://example.com/source",
        summary: "Please review",
        action: "Review the attachment",
      };
      yield* inbox.sync({ items: [mail], sources: [{ source: "gmail", ok: true }] });
      const [item] = (yield* inbox.snapshot({})).items;
      expect(item).toMatchObject(mail);
      const link = heliosMailMessageUrl(item!.mailMessageId!);
      expect(link).toBe("message://%3Cactual%2Btag%40example.com%3E");
      expect(isHeliosMailMessageUrl(link!)).toBe(true);
      expect(isHeliosMailMessageUrl("message://%3Cinjected%0Aheader%40example.com%3E")).toBe(false);
      expect(heliosMailMessageUrl("42")).toBeNull();
      yield* inbox.sync({
        items: [{ ...mail, action: "Reply directly" }],
        sources: [{ source: "gmail", ok: true }],
      });
      expect((yield* inbox.snapshot({})).items).toMatchObject([{ action: "Reply directly" }]);
      yield* inbox.update({ ids: [item!.id], state: "done" });
    }),
  );

  it.effect("lets an authorized agent add a to-do and read the persisted result", () =>
    Effect.gen(function* () {
      const storage = yield* HeliosInbox.HeliosInbox;
      const dependencies = Layer.mergeAll(
        liveThreadsLayer,
        Layer.succeed(HeliosInbox.HeliosInbox, storage),
        Layer.mock(PeerForwarding.PeerForwarding)({}),
        Layer.succeed(McpInvocationContext.McpInvocationContext, {
          environmentId: EnvironmentId.make("environment"),
          requestNamespace: "thread:agent",
          client: undefined,
          thread: {
            threadId: ThreadId.make("agent"),
            providerInstanceId: ProviderInstanceId.make("codex"),
            providerSessionId: "session",
          },
          issuedAt: 0,
          capabilities: new Set(["orchestration" as const]),
        }),
        SecureRandom.layerWebCrypto,
      );
      const toolkit = yield* HeliosToolkit.pipe(
        Effect.provide(
          McpToolAccess.HandlersLayer.layer(HeliosHandlers.layer).pipe(Layer.provide(dependencies)),
        ),
      );
      const result = yield* toolkit
        .handle("helios_inbox_create", { title: "Call the supplier" })
        .pipe(Stream.unwrap, Stream.runCollect, Effect.provide(dependencies));
      const saved = (yield* storage.snapshot({})).items.find(
        (item) => item.title === "Call the supplier",
      );
      expect(saved).toMatchObject({ source: "manual", state: "open", threadId: null });
      expect(result.at(-1)?.result).toEqual(saved);
      yield* storage.update({ ids: [saved!.id], state: "done" });
    }),
  );

  it.effect(
    "reconciles Todoist occurrences without reopening handled work or replacing manual tasks",
    () =>
      Effect.gen(function* () {
        const inbox = yield* HeliosInbox.HeliosInbox;
        const date = "2026-12-05";
        const task = (id: string, dueDate: string, priority: number) => ({
          id,
          title: id,
          dueDate,
          priority,
          url: `https://app.todoist.com/app/task/${id}`,
        });
        const manual = yield* inbox.create({ title: "Keep manual work" });
        yield* inbox.syncTodoist({
          date,
          tasks: [
            task("z", date, 4),
            task("a", date, 4),
            task("low", date, 1),
            task("recurring", "2026-12-03", 3),
            task("overdue-low", "2026-12-04", 1),
            task("future", "2026-12-07", 4),
          ],
        });
        const snapshot = yield* inbox.snapshot({});
        expect(
          snapshot.items.filter((item) => item.source === "todoist").map((item) => item.title),
        ).toEqual(["a", "z", "recurring", "overdue-low", "low"]);
        const recurringId = snapshot.items.find((item) => item.title === "recurring")!.id;
        yield* inbox.update({ ids: [recurringId], state: "done" });
        yield* inbox.syncTodoist({ date, tasks: [task("recurring", "2026-12-03", 3)] });
        expect((yield* inbox.snapshot({})).items).toEqual([manual]);
        yield* inbox.syncTodoist({ date, tasks: [task("recurring", date, 3)] });
        const nextId = (yield* inbox.snapshot({})).items.find(
          (item) => item.title === "recurring",
        )?.id;
        expect(nextId).not.toBe(recurringId);
        yield* inbox.syncTodoist({ date: "2026-12-06", tasks: [task("recurring", date, 3)] });
        expect(
          (yield* inbox.snapshot({})).items.find((item) => item.title === "recurring")?.id,
        ).toBe(nextId);
        yield* inbox.syncTodoist({ date: "2026-12-06", tasks: [] });
        expect((yield* inbox.snapshot({})).items).toEqual([manual]);
        yield* inbox.update({ ids: [manual.id], state: "done" });
      }),
  );

  it.effect(
    "moves an older Today snapshot into Inbox without resolving existing Todoist items",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const snapshot = {
          date: "2026-12-07",
          tasks: [
            {
              id: "today",
              title: "Today's task",
              url: "https://app.todoist.com/app/task/today",
              dueDate: "2026-12-07",
              priority: 2,
            },
          ],
        };
        const inbox = yield* HeliosInbox.HeliosInbox;
        yield* inbox.syncTodoist({
          date: snapshot.date,
          tasks: [{ ...snapshot.tasks[0]!, id: "earlier", dueDate: "2026-12-06" }],
        });
        yield* sql`UPDATE helios_meta SET value = ${JSON.stringify(snapshot)} WHERE key = 'todoistToday'`;
        const items = yield* Effect.gen(function* () {
          const updated = yield* HeliosInbox.HeliosInbox;
          return (yield* updated.snapshot({})).items;
        }).pipe(Effect.provide(Layer.fresh(HeliosInbox.layer)));
        expect(items.map((item) => item.externalId)).toEqual([
          "earlier:2026-12-06",
          "today:2026-12-07",
        ]);
        yield* inbox.syncTodoist({ date: snapshot.date, tasks: [] });
      }),
  );

  it.effect("projects thread metadata and includes a short chat preview only when requested", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const message = (
        id: string,
        threadId: string,
        role: string,
        at: string,
        text: string,
        senderThreadId?: string,
        streaming = false,
      ) =>
        sql`INSERT INTO orchestration_v2_projection_messages
              (message_id, thread_id, role, streaming, created_at, updated_at, payload_json)
            VALUES (${id}, ${threadId}, ${role}, ${Number(streaming)}, ${at}, ${at}, ${JSON.stringify({ text, senderThreadId })})`;
      yield* message("m1", "t1", "user", "2026-12-01T10:00:00Z", "Implement NN-2704 please");
      yield* message("m2", "t1", "user", "2026-12-01T11:00:00Z", "Also AI-1");
      yield* message("m3", "t2", "user", "2026-12-01T10:00:00Z", "No ticket here", "t1");
      yield* message("m4", "t1", "user", "2026-12-01T12:00:00Z", "Later word", "t2");
      const brief = "Own the migration. ".repeat(12);
      yield* message("m5", "t4", "user", "2026-12-01T13:00:00Z", brief, "lead");
      yield* message("m6", "t5", "user", "2026-12-01T14:00:00Z", brief, "t1");
      yield* message(
        "m7",
        "t6",
        "user",
        "2026-12-01T15:00:00Z",
        "From [CJIS lead](t3-thread://v2/env-1/mcp:lead-2):\n\nWhat does this mean?",
      );
      const at = "2026-12-01T10:00:00Z";
      yield* sql`INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, archived_at, payload_json)
          VALUES ('t1', 'project', 'Build', 'codex', 'auto', 'default', ${at}, ${at}, NULL, '{}'),
                 ('t2', 'project', 'Finished', 'codex', 'auto', 'default', ${at}, ${at}, ${at}, '{}')`;
      yield* message(
        "m8",
        "t1",
        "assistant",
        "2026-12-01T16:00:00Z",
        "## **Checks passed**\n\nDetails.",
      );
      yield* message("m9", "t1", "assistant", "2026-12-01T17:00:00Z", "Streaming", undefined, true);
      yield* message("m10", "t1", "system", "2026-12-01T18:00:00Z", "Private system context");
      yield* sql`INSERT INTO orchestration_v2_command_receipts
        (command_id, thread_id, command_type, accepted_at, result_sequence, status)
        VALUES ('scheduled-task:new', 't2', 'thread.create', '2026-12-01T10:00:00Z', 1, 'accepted'),
               ('scheduled-task:existing', 't1', 'turn.start', '2026-12-01T12:00:00Z', 2, 'accepted')`;
      yield* sql`INSERT INTO helios_thread_sources (session_id, thread_id, fingerprint)
        VALUES ('session-1', 't3', 'fingerprint')`;
      yield* sql`INSERT INTO scheduled_tasks
        (task_id, title, prompt, enabled, schedule_json, project_id, thread_id,
         workspace_strategy_json, model_selection_json, runtime_mode, interaction_mode, created_by,
         creation_source, created_at, updated_at, last_run_status, run_count)
        VALUES ('watch', 'Watch', 'Check', 1, '{}', 'project', 't7', '{}', '{}', 'auto', 'default',
                'user', 'web', ${at}, ${at}, 'never', 0)`;
      const inbox = yield* HeliosInbox.HeliosInbox;
      const [first] = yield* inbox
        .subscribe({ includeThreadPreviews: true })
        .pipe(Stream.take(1), Stream.runCollect);
      const [ordinary] = yield* inbox.subscribe({}).pipe(Stream.take(1), Stream.runCollect);
      expect(ordinary?.threadPreviews).toBeUndefined();
      expect(first?.threadPreviews).toEqual({ t1: "Checks passed" });
      expect(first?.threadTickets).toEqual({ t1: ["NN-2704"] });
      expect(first?.threadParents).toEqual({
        t2: "t1",
        t4: "lead",
        t5: "lead",
        t6: "mcp:lead-2",
      });
      expect(first?.scheduledThreadIds).toEqual(["t2", "t7"]);
      expect(first?.importedThreadIds).toEqual(["t3"]);
      expect((yield* inbox.snapshot({})).threadTickets).toBeUndefined();
    }),
  );

  it.effect("closes a thread's ask when Serge writes in that thread, not when a thread does", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const message = (id: string, at: string, senderThreadId?: string) =>
        sql`INSERT INTO orchestration_v2_projection_messages
            (message_id, thread_id, role, streaming, created_at, updated_at, payload_json)
          VALUES (${id}, 'asker', 'user', 0, ${at}, ${at}, ${JSON.stringify({ text: "x", senderThreadId })})`;
      const inbox = yield* HeliosInbox.HeliosInbox;
      const threadId = ThreadId.make("asker");
      yield* inbox.ask({ threadId, title: "Pick a schema" });
      const asked = yield* inbox.ask({ threadId, title: "Merge the PR?", risk: "medium" });
      expect(asked).toMatchObject({ id: "helios:ask:asker", source: "helios", tier: 1, threadId });
      expect((yield* inbox.snapshot({})).items).toEqual([asked]);

      yield* message("from-home", "2026-12-01T10:00:00Z", "home");
      expect((yield* inbox.snapshot({})).items).toEqual([asked]);
      yield* message("from-serge", "2026-12-01T11:00:00Z");
      expect((yield* inbox.snapshot({})).items).toEqual([]);
    }),
  );

  it.effect(
    "resolves an item a later scan no longer reports, and keeps it when the scan failed",
    () =>
      Effect.gen(function* () {
        const inbox = yield* HeliosInbox.HeliosInbox;
        expect(yield* inbox.sync(scan([slack("a"), slack("b")]))).toMatchObject({ added: 2 });

        yield* inbox.sync(scan([], false));
        expect((yield* inbox.snapshot({})).items.map((item) => item.externalId)).toEqual([
          "a",
          "b",
        ]);

        expect(yield* inbox.sync(scan([slack("b")]))).toMatchObject({ resolved: 1, open: 1 });
        const all = yield* inbox.snapshot({ includeClosed: true });
        expect(all.items.find((item) => item.externalId === "a")?.state).toBe("resolved");
        expect(all.lastScan?.sources).toEqual([{ source: "slack", ok: true }]);
      }),
  );

  it.effect("keeps an item the user closed unless the source shows newer activity", () =>
    Effect.gen(function* () {
      const inbox = yield* HeliosInbox.HeliosInbox;
      yield* inbox.sync(scan([slack("c")]));
      yield* inbox.update({ ids: ["slack:c"], state: "done" });

      yield* inbox.sync(scan([slack("c")]));
      expect((yield* inbox.snapshot({})).items.some((item) => item.id === "slack:c")).toBe(false);

      yield* inbox.sync(scan([slack("c", "2026-12-01T12:00:00Z")]));
      expect((yield* inbox.snapshot({})).items.find((item) => item.id === "slack:c")?.state).toBe(
        "open",
      );
    }),
  );

  it.effect("replaces the day's priorities and serves them with the snapshot", () =>
    Effect.gen(function* () {
      const inbox = yield* HeliosInbox.HeliosInbox;
      const priority = (title: string, status: "todo" | "done") => ({
        title,
        why: null,
        status,
        threadIds: [],
        links: [],
      });
      yield* inbox.setPriorities({ date: "2026-12-02", items: [priority("Ship CJIS", "todo")] });
      yield* inbox.setPriorities({
        date: "2026-12-02",
        items: [priority("Ship CJIS", "done"), priority("Review #1456", "todo")],
      });
      const { priorities } = yield* inbox.snapshot({});
      expect(priorities?.items.map((item) => `${item.title}:${item.status}`)).toEqual([
        "Ship CJIS:done",
        "Review #1456:todo",
      ]);
    }),
  );

  it.effect("shows a later item as open once its snooze passes", () =>
    Effect.gen(function* () {
      const inbox = yield* HeliosInbox.HeliosInbox;
      yield* TestClock.setTime(Date.parse("2026-12-01T09:00:00Z"));
      yield* inbox.sync(scan([slack("d")]));
      yield* inbox.update({
        ids: ["slack:d"],
        state: "later",
        snoozedUntil: "2026-12-02T09:00:00Z",
      });
      expect((yield* inbox.snapshot({})).items.find((item) => item.id === "slack:d")?.state).toBe(
        "later",
      );
      yield* TestClock.adjust("1 day");
      expect((yield* inbox.snapshot({})).items.find((item) => item.id === "slack:d")?.state).toBe(
        "open",
      );
    }),
  );
});
