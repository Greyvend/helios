import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import type { HeliosInboxSyncInput } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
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
  it.effect("tells live clients the tickets each thread's first message names", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const message = (id: string, threadId: string, role: string, at: string, text: string) =>
        sql`INSERT INTO orchestration_v2_projection_messages
              (message_id, thread_id, role, streaming, created_at, updated_at, payload_json)
            VALUES (${id}, ${threadId}, ${role}, 0, ${at}, ${at}, ${JSON.stringify({ text })})`;
      yield* message("m1", "t1", "user", "2026-12-01T10:00:00Z", "Implement NN-2704 please");
      yield* message("m2", "t1", "user", "2026-12-01T11:00:00Z", "Also AI-1");
      yield* message("m3", "t2", "user", "2026-12-01T10:00:00Z", "No ticket here");
      const inbox = yield* HeliosInbox.HeliosInbox;
      const [first] = yield* inbox.subscribe({}).pipe(Stream.take(1), Stream.runCollect);
      expect(first?.threadTickets).toEqual({ t1: ["NN-2704"] });
      expect((yield* inbox.snapshot({})).threadTickets).toBeUndefined();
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
