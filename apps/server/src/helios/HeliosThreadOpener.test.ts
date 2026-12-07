// @effect-diagnostics nodeBuiltinImport:off -- the fixture home is laid out before the layer builds.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  EventId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2TurnItem,
  type OrchestratorMcpThreadImportInput,
} from "@t3tools/contracts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ThreadCommandExecutor from "../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadImportService from "../orchestration-v2/ThreadImportService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as HeliosInbox from "./HeliosInbox.ts";
import * as HeliosThreadOpener from "./HeliosThreadOpener.ts";

const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "helios-opener-"));
const sessionId = "local_11111111-2222-3333-4444-555555555555";
const cliSessionId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const repo = NodePath.join(home, "dev/repo");
const sessionDir = NodePath.join(
  home,
  "Library/Application Support/Claude/claude-code-sessions/account/org",
);
const transcriptDir = NodePath.join(home, ".claude/projects/-dev-repo");
NodeFS.mkdirSync(sessionDir, { recursive: true });
NodeFS.mkdirSync(transcriptDir, { recursive: true });
NodeFS.writeFileSync(
  NodePath.join(sessionDir, `${sessionId}.json`),
  JSON.stringify({ sessionId, cliSessionId, cwd: `${repo}/packages/app`, title: "Fix the build" }),
);
const earlierSessionId = "99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const jsonl = (records: ReadonlyArray<object>) =>
  records.map((record) => JSON.stringify(record)).join("\n");
// The session started in another file, which its compaction names.
NodeFS.writeFileSync(
  NodePath.join(transcriptDir, `${earlierSessionId}.jsonl`),
  jsonl([
    {
      type: "user",
      uuid: "brief",
      parentUuid: null,
      turnOrigin: "host_synthetic",
      timestamp: "2026-12-01T09:59:00.000Z",
      message: {
        role: "user",
        content: "<system-reminder>\nLinked sessions now\n</system-reminder>\n\nBackground: fix CI",
      },
    },
    {
      type: "user",
      uuid: "u1",
      parentUuid: "brief",
      origin: { kind: "human" },
      turnOrigin: "human",
      timestamp: "2026-12-01T10:00:00.000Z",
      message: {
        role: "user",
        content:
          "<system-reminder>\nLinked sessions now\n</system-reminder>\n\n\nWhy does the build fail?",
      },
    },
    {
      type: "assistant",
      uuid: "a1",
      parentUuid: "u1",
      timestamp: "2026-12-01T10:01:00.000Z",
      message: {
        id: "m1",
        role: "assistant",
        content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "vp build" } }],
      },
    },
    {
      type: "user",
      uuid: "r1",
      parentUuid: "a1",
      timestamp: "2026-12-01T10:01:30.000Z",
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "t1", content: "error: missing import" }],
      },
    },
    {
      type: "user",
      uuid: "rewound",
      parentUuid: "r1",
      timestamp: "2026-12-01T10:01:40.000Z",
      message: { role: "user", content: "A message the user rewound" },
    },
    {
      type: "assistant",
      uuid: "a2",
      parentUuid: "r1",
      timestamp: "2026-12-01T10:02:00.000Z",
      message: {
        id: "m2",
        role: "assistant",
        content: [{ type: "text", text: "A missing import." }],
      },
    },
  ]),
);
NodeFS.writeFileSync(
  NodePath.join(transcriptDir, `${cliSessionId}.jsonl`),
  jsonl([
    {
      type: "system",
      subtype: "compact_boundary",
      uuid: "b1",
      parentUuid: null,
      logicalParentUuid: "a2",
      timestamp: "2026-12-01T11:00:00.000Z",
      compactMetadata: { preTokens: 9000, postTokens: 1000 },
    },
    {
      type: "user",
      uuid: "s1",
      parentUuid: "b1",
      isCompactSummary: true,
      timestamp: "2026-12-01T11:00:00.000Z",
      message: {
        role: "user",
        content: `Summary. Read the full transcript at: ${transcriptDir}/${earlierSessionId}.jsonl`,
      },
    },
    // The compaction keeps the last reply, copied under its own uuid.
    {
      type: "assistant",
      uuid: "a2",
      parentUuid: "s1",
      timestamp: "2026-12-01T10:02:00.000Z",
      message: {
        id: "m2",
        role: "assistant",
        content: [{ type: "text", text: "A missing import." }],
      },
    },
    {
      type: "user",
      uuid: "c1",
      parentUuid: "a2",
      timestamp: "2026-12-01T11:00:00.000Z",
      message: { role: "user", content: "<command-name>/compact</command-name>" },
    },
    {
      type: "user",
      uuid: "n1",
      parentUuid: "c1",
      origin: { kind: "task-notification" },
      turnOrigin: "task_notification",
      promptSource: "system",
      timestamp: "2026-12-01T11:01:00.000Z",
      message: { role: "user", content: "<task-notification>done</task-notification>" },
    },
    {
      type: "user",
      uuid: "p1",
      parentUuid: "n1",
      isMeta: true,
      origin: { kind: "peer", name: "orchestrator", body: "hi" },
      timestamp: "2026-12-01T11:02:00.000Z",
      message: { role: "user", content: "Another Claude session sent a message: hi" },
    },
    {
      type: "user",
      uuid: "u2",
      parentUuid: "p1",
      timestamp: "2026-12-01T11:05:00.000Z",
      message: { role: "user", content: "Fix it" },
    },
  ]),
);

const imported: Array<OrchestratorMcpThreadImportInput> = [];
const written: Array<OrchestrationV2DomainEvent> = [];
const runs: Array<unknown> = [];
const threadId = ThreadId.make("thread:import:1");
const project = { id: ProjectId.make("project:repo"), workspaceRoot: repo, deletedAt: null };

/** The thread's turn items as the projection would hold them after `written`. */
const turnItems = () => {
  const items = new Map<string, OrchestrationV2TurnItem>();
  for (const event of written) {
    if (event.type === "turn-item.updated") items.set(event.payload.id, event.payload);
  }
  return [...items.values()].toSorted((a, b) => a.ordinal - b.ordinal);
};
/** What the timeline shows; clients hide a withdrawn reply. */
const shown = () =>
  turnItems().flatMap((item) => {
    if (item.type === "user_message" || item.type === "assistant_message") {
      return item.status === "cancelled" && item.text === "" ? [] : [`${item.type}: ${item.text}`];
    }
    if (item.type === "command_execution") return [`command: ${item.input} -> ${item.output}`];
    if (item.type === "dynamic_tool") return [`${item.title}: ${String(item.output)}`];
    return [item.type];
  });

const layer = HeliosThreadOpener.layer.pipe(
  Layer.provideMerge(HeliosInbox.layer),
  Layer.provide(
    Layer.mergeAll(
      Layer.mock(ThreadImportService.ThreadImportService)({
        importThread: (input) =>
          Effect.sync(() => {
            imported.push(input);
            return {
              threadId,
              projectId: input.projectId,
              created: true,
              runId: RunId.make("run:1"),
            };
          }),
      }),
      Layer.mock(ThreadManagement.ThreadManagementService)({
        getThreadRecords: () =>
          Effect.sync(() => ({
            thread: {
              deletedAt: null,
              historyOrigin: "v1_import",
              createdAt: DateTime.makeUnsafe(0),
            },
            turnItems: turnItems(),
            runs: [...runs],
          })) as never,
      }),
      Layer.mock(EventSink.EventSinkV2)({
        write: ({ events }) =>
          Effect.sync(() => {
            written.push(...events);
            return events;
          }) as never,
      }),
      IdAllocator.layer,
      ThreadCommandExecutor.layer,
      Layer.mock(ProjectService.ProjectService)({
        snapshot: Effect.succeed({
          projects: [project] as never,
          updatedAt: "2026-12-01T10:00:00.000Z",
        }),
      }),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        ensureScratchProject: Effect.succeed({ projectId: ProjectId.make("scratch") }),
        namedProjectsRoot: NodePath.join(home, "projects"),
      }),
      Layer.mock(ServerEnvironment.ServerEnvironment)({
        getEnvironmentId: Effect.succeed(EnvironmentId.make("env:local")),
      }),
      Layer.succeed(HostProcess.HomeDirectory, home),
    ),
  ),
  Layer.provideMerge(SqlitePersistence.layerMemory),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "helios-opener-" })),
  Layer.provideMerge(NodeServices.layer),
);

it.layer(layer)("HeliosThreadOpener", (it) => {
  it.effect("imports the whole session across files and compactions, then follows it", () =>
    Effect.gen(function* () {
      const inbox = yield* HeliosInbox.HeliosInbox;
      const opener = yield* HeliosThreadOpener.HeliosThreadOpener;
      yield* inbox.sync({
        items: [
          {
            source: "claude",
            externalId: sessionId,
            title: "Say whether the build fix can ship",
            who: "Fix the build",
            quote: null,
            url: null,
            tier: 1,
            at: "2026-12-01T10:01:00.000Z",
          },
        ],
        sources: [{ source: "claude", ok: true }],
      });
      const id = `claude:${sessionId}`;
      // An earlier import wrote more message slots, one of them injected text.
      const stale = TurnItemId.make(`thread-import:v1:turn-item:${threadId}:000009`);
      const at = DateTime.makeUnsafe("2026-12-01T09:00:00.000Z");
      written.push({
        id: EventId.make("old-import"),
        type: "turn-item.updated",
        threadId,
        occurredAt: at,
        payload: {
          id: stale,
          threadId,
          runId: null,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 10,
          status: "completed",
          title: null,
          startedAt: at,
          completedAt: at,
          updatedAt: at,
          createdBy: "user",
          creationSource: "server",
          type: "user_message",
          messageId: MessageId.make(`${threadId}:000009`),
          inputIntent: "turn_start",
          text: "<system-reminder>Linked sessions now</system-reminder>",
          attachments: [],
        },
      });

      yield* opener.syncSessions;
      expect(imported).toHaveLength(0);
      expect((yield* inbox.snapshot({})).items[0]?.threadId).toBeNull();
      expect(yield* opener.open({ id })).toEqual({ threadId });
      expect(imported).toHaveLength(1);
      expect(imported[0]).toMatchObject({
        projectId: project.id,
        title: "Fix the build",
        worktreePath: `${repo}/packages/app`,
        source: { threadId: cliSessionId },
      });
      expect(shown()).toEqual([
        "Status: Linked sessions now",
        "Context from the session that started this one: Background: fix CI",
        "Status: Linked sessions now",
        "user_message: Why does the build fail?",
        "command: vp build -> error: missing import",
        "assistant_message: A missing import.",
        "compaction",
        "Task update: done",
        "Message from orchestrator: hi",
        "user_message: Fix it",
      ]);
      const [item] = (yield* inbox.snapshot({})).items;
      expect(item?.threadId).toBe(threadId);

      const before = written.length;
      expect(yield* opener.open({ id })).toEqual({ threadId });
      yield* opener.syncSessions;
      expect(written).toHaveLength(before);

      NodeFS.appendFileSync(
        NodePath.join(transcriptDir, `${cliSessionId}.jsonl`),
        `\n${JSON.stringify({
          type: "assistant",
          uuid: "a3",
          parentUuid: "u2",
          timestamp: "2026-12-01T11:06:00.000Z",
          message: { id: "m3", role: "assistant", content: [{ type: "text", text: "Fixed." }] },
        })}`,
      );
      yield* opener.syncSessions;
      expect(shown().at(-1)).toBe("assistant_message: Fixed.");
      expect(written).toHaveLength(before + 2);

      // Answering in Helios lets the request go; the thread stops following the session.
      runs.push({});
      yield* opener.syncSessions;
      expect((yield* inbox.snapshot({ includeClosed: true })).items[0]?.state).toBe("done");
    }),
  );
  it.effect("closes the inbox item of a thread archived or settled anywhere", () =>
    Effect.gen(function* () {
      const inbox = yield* HeliosInbox.HeliosInbox;
      const opener = yield* HeliosThreadOpener.HeliosThreadOpener;
      const sql = yield* SqlClient.SqlClient;
      yield* inbox.sync({
        items: [
          {
            source: "slack",
            externalId: "archived-ask",
            title: "Reply to Paul about the rollout",
            who: "Paul",
            quote: null,
            url: null,
            tier: 1,
            at: "2026-12-01T10:00:00.000Z",
          },
          {
            source: "slack",
            externalId: "settled-ask",
            title: "Answer Leo about the alert",
            who: "Leo",
            quote: null,
            url: null,
            tier: 1,
            at: "2026-12-01T10:00:00.000Z",
          },
        ],
        sources: [{ source: "slack", ok: true }],
      });
      yield* inbox.update({
        ids: ["slack:archived-ask"],
        state: "open",
        threadId: ThreadId.make("thread:archived"),
      });
      yield* inbox.update({
        ids: ["slack:settled-ask"],
        state: "open",
        threadId: ThreadId.make("thread:settled"),
      });
      yield* sql`
        INSERT INTO orchestration_v2_projection_threads (thread_id, project_id, title,
          default_provider, runtime_mode, interaction_mode, created_at, updated_at, archived_at,
          payload_json)
        VALUES ('thread:archived', 'project', 'Reply to Paul', 'claudeAgent', 'full-access',
          'default', '2026-12-01T10:00:00.000Z', '2026-12-01T11:00:00.000Z',
          '2026-12-01T11:00:00.000Z', '{}'),
          ('thread:settled', 'project', 'Answer Leo', 'claudeAgent', 'full-access',
          'default', '2026-12-01T10:00:00.000Z', '2026-12-01T11:00:00.000Z', NULL,
          '{"settledAt":"2026-12-01T11:00:00.000Z","settledOverride":"settled"}')`;
      yield* opener.syncSessions;
      const { items } = yield* inbox.snapshot({ includeClosed: true });
      expect(items.find((item) => item.id === "slack:archived-ask")?.state).toBe("done");
      expect(items.find((item) => item.id === "slack:settled-ask")?.state).toBe("done");
    }),
  );

  it.effect("keeps an unmatched session out of the first registered project", () =>
    Effect.gen(function* () {
      const inbox = yield* HeliosInbox.HeliosInbox;
      const opener = yield* HeliosThreadOpener.HeliosThreadOpener;
      const externalId = "local_unmatched";
      const nativeId = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
      NodeFS.writeFileSync(
        NodePath.join(sessionDir, `${externalId}.json`),
        JSON.stringify({ cliSessionId: nativeId, cwd: home, title: "Personal chat" }),
      );
      NodeFS.copyFileSync(
        NodePath.join(transcriptDir, `${cliSessionId}.jsonl`),
        NodePath.join(transcriptDir, `${nativeId}.jsonl`),
      );
      yield* inbox.sync({
        items: [
          {
            source: "claude",
            externalId,
            title: "Personal chat",
            who: null,
            quote: null,
            url: null,
            tier: 2,
            at: "2026-12-01T10:01:00.000Z",
          },
        ],
        sources: [{ source: "claude", ok: true }],
      });
      yield* opener.open({ id: `claude:${externalId}` });
      expect(imported.at(-1)).toMatchObject({ title: "Personal chat", projectId: "scratch" });
    }),
  );
});
