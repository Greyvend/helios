// Inbox items from other agent apps name a session Helios has no thread for yet. Opening one
// copies its transcript into a Helios thread, once, so it reads and continues like any other.
import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_BY_PROVIDER,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  HeliosInboxError,
  HeliosInboxItem,
  type HeliosInboxOpenInput,
  type HeliosInboxOpenResult,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ThreadImportService from "../orchestration-v2/ThreadImportService.ts";
import { parseAgentSessionTranscript } from "../project/AgentSessionScanner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as HeliosInbox from "./HeliosInbox.ts";

const CLAUDE = ProviderInstanceId.make("claudeAgent");
const SESSION_ID = /^local_[A-Za-z0-9-]{1,100}$/;
const CLI_SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SessionFile = Schema.Struct({
  cliSessionId: Schema.String,
  cwd: Schema.String,
  title: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
});
const decodeSession = Schema.decodeUnknownEffect(Schema.fromJsonString(SessionFile));
const isInboxError = Schema.is(HeliosInboxError);
const decodeItem = Schema.decodeUnknownEffect(Schema.fromJsonString(HeliosInboxItem));

export class HeliosThreadOpener extends Context.Service<
  HeliosThreadOpener,
  {
    readonly open: (
      input: HeliosInboxOpenInput,
    ) => Effect.Effect<HeliosInboxOpenResult, HeliosInboxError>;
  }
>()("t3/helios/HeliosThreadOpener") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const inbox = yield* HeliosInbox.HeliosInbox;
  const imports = yield* ThreadImportService.ThreadImportService;
  const projects = yield* ProjectService.ProjectService;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const sessionsDir = path.join(home, "Library/Application Support/Claude/claude-code-sessions");
  const transcriptsDir = path.join(home, ".claude/projects");

  const children = (dir: string) =>
    fs.readDirectory(dir).pipe(
      Effect.map((names) => names.map((name) => path.join(dir, name))),
      Effect.orElseSucceed((): ReadonlyArray<string> => []),
    );

  /** The first existing `<dir>/<name>` under any of `dirs`. */
  const findIn = Effect.fn("HeliosThreadOpener.findIn")(function* (
    dirs: ReadonlyArray<string>,
    name: string,
  ) {
    for (const dir of dirs) {
      const candidate = path.join(dir, name);
      if (yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false))) return candidate;
    }
    return null;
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

      const accounts = (yield* Effect.forEach(yield* children(sessionsDir), children)).flat();
      const sessionPath = yield* findIn(accounts, `${item.externalId}.json`);
      if (sessionPath === null) {
        return yield* new HeliosInboxError({ message: "The session for this item is gone." });
      }
      const session = yield* decodeSession(yield* fs.readFileString(sessionPath));
      if (!CLI_SESSION_ID.test(session.cliSessionId)) {
        return yield* new HeliosInboxError({ message: "The session has no transcript yet." });
      }
      const transcriptPath = yield* findIn(
        yield* children(transcriptsDir),
        `${session.cliSessionId}.jsonl`,
      );
      if (transcriptPath === null) {
        return yield* new HeliosInboxError({ message: "The session's transcript is gone." });
      }
      const stat = yield* fs.stat(transcriptPath);
      const transcript = parseAgentSessionTranscript({
        source: "claudeAgent",
        providerInstanceId: CLAUDE,
        fallbackSessionId: session.cliSessionId,
        lastActiveAtMs: Option.match(stat.mtime, {
          onNone: () => 0,
          onSome: (mtime) => mtime.getTime(),
        }),
        contents: yield* fs.readFileString(transcriptPath),
      });

      const project = yield* projectFor(session.cwd);
      if (project === null) {
        return yield* new HeliosInboxError({ message: "Add a project before opening threads." });
      }
      const inProject = session.cwd !== project.workspaceRoot && session.cwd !== home;
      const imported = yield* imports.importThread({
        source: {
          environmentId: yield* environment.getEnvironmentId,
          threadId: ThreadId.make(session.cliSessionId),
          handoffId: "helios-open",
        },
        projectId: project.id,
        title:
          (session.title ?? transcript?.title ?? item.title).trim().slice(0, 512) || item.title,
        modelSelection: {
          instanceId: CLAUDE,
          model:
            session.model ??
            transcript?.model ??
            DEFAULT_MODEL_BY_PROVIDER[ProviderDriverKind.make("claudeAgent")] ??
            DEFAULT_MODEL,
        },
        ...(inProject ? { worktreePath: session.cwd } : {}),
        messages: (transcript?.messages ?? []).map((message) => ({
          ...message,
          text: message.text.slice(0, 200_000),
        })),
        runtimeMode: DEFAULT_RUNTIME_MODE,
        interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
        linkOrigin: undefined,
      });
      yield* inbox.update({ ids: [item.id], state: item.state, threadId: imported.threadId });
      return { threadId: imported.threadId };
    },
    Effect.mapError((cause) =>
      isInboxError(cause)
        ? cause
        : new HeliosInboxError({ message: "Could not open this thread.", cause }),
    ),
  );

  return HeliosThreadOpener.of({ open });
});

export const layer = Layer.effect(HeliosThreadOpener, make);
