// @effect-diagnostics nodeBuiltinImport:off -- the fixture home is laid out before the layer builds.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  ProjectId,
  RunId,
  ThreadId,
  type OrchestratorMcpThreadImportInput,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ThreadImportService from "../orchestration-v2/ThreadImportService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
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
NodeFS.writeFileSync(
  NodePath.join(transcriptDir, `${cliSessionId}.jsonl`),
  [
    {
      type: "user",
      uuid: "u1",
      sessionId: cliSessionId,
      timestamp: "2026-12-01T10:00:00.000Z",
      message: { role: "user", content: "Why does the build fail?" },
    },
    {
      type: "assistant",
      uuid: "a1",
      sessionId: cliSessionId,
      timestamp: "2026-12-01T10:01:00.000Z",
      message: { role: "assistant", content: [{ type: "text", text: "A missing import." }] },
    },
  ]
    .map((record) => JSON.stringify(record))
    .join("\n"),
);

const imported: Array<OrchestratorMcpThreadImportInput> = [];
const project = { id: ProjectId.make("project:repo"), workspaceRoot: repo, deletedAt: null };

const layer = HeliosThreadOpener.layer.pipe(
  Layer.provideMerge(HeliosInbox.layer),
  Layer.provide(
    Layer.mergeAll(
      Layer.mock(ThreadImportService.ThreadImportService)({
        importThread: (input) =>
          Effect.sync(() => {
            imported.push(input);
            return {
              threadId: ThreadId.make("thread:import:1"),
              projectId: input.projectId,
              created: true,
              runId: RunId.make("run:1"),
            };
          }),
      }),
      Layer.mock(ProjectService.ProjectService)({
        snapshot: Effect.succeed({
          projects: [project] as never,
          updatedAt: "2026-12-01T10:00:00.000Z",
        }),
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
  it.effect("imports a session into the project holding it once, then reuses the thread", () =>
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

      expect(yield* opener.open({ id })).toEqual({ threadId: "thread:import:1" });
      expect(imported).toHaveLength(1);
      expect(imported[0]).toMatchObject({
        projectId: project.id,
        title: "Fix the build",
        worktreePath: `${repo}/packages/app`,
        source: { threadId: cliSessionId },
      });
      expect(imported[0]?.messages.map((message) => [message.role, message.text])).toEqual([
        ["user", "Why does the build fail?"],
        ["assistant", "A missing import."],
      ]);

      expect(yield* opener.open({ id })).toEqual({ threadId: "thread:import:1" });
      expect(imported).toHaveLength(1);
      const [item] = (yield* inbox.snapshot({})).items;
      expect(item?.threadId).toBe("thread:import:1");
    }),
  );
});
