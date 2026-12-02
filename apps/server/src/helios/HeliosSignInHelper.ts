// T3 signs an MCP server in through the live agent session that reported it, and an agent session
// only exists while a turn has run recently. When that session is gone, Helios brings up a hidden
// helper thread on the same provider with one cheap turn and signs in through it. The agent keeps
// the credential itself, so every thread on that provider is signed in afterwards.
import {
  CommandId,
  MessageId,
  ProviderMcpSignInError,
  type ModelSelection,
  type OrchestrationV2ProviderThread,
  type ProjectId,
  type ProviderInstanceId,
  type ThreadId,
} from "@t3tools/contracts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";

const HELPER_TAGS = ["helios:system", "helios:sign-in"] as const;
const HELPER_PROMPT =
  "Helios started this session only to sign an MCP server in. Reply with OK and nothing else.";
const HELPER_TURN_TIMEOUT_MS = 120_000;

export interface LiveSignInSession {
  readonly providerThread: OrchestrationV2ProviderThread;
  readonly mcpSignIn: NonNullable<ProviderAdapter.ProviderAdapterV2SessionRuntime["mcpSignIn"]>;
}

export class HeliosSignInHelper extends Context.Service<
  HeliosSignInHelper,
  {
    /** A live session on `threadId`'s provider that can sign MCP servers in, started if needed. */
    readonly liveSession: (
      threadId: ThreadId,
      server: string,
    ) => Effect.Effect<LiveSignInSession, ProviderMcpSignInError>;
  }
>()("t3/helios/HeliosSignInHelper") {}

const make = Effect.gen(function* () {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const launcher = yield* ThreadLaunchService.ThreadLaunchService;
  const sessions = yield* ProviderSessionManager.ProviderSessionManagerV2;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const random = yield* SecureRandom.SecureRandom;
  const helpers = yield* Ref.make(
    new Map<ProviderInstanceId, { threadId: ThreadId; projectId: ProjectId }>(),
  );
  // One helper turn at a time, so two clicks never launch two helpers.
  const lock = yield* Semaphore.make(1);
  const newId = () => random.uuidV4();

  const liveOf = Effect.fn("HeliosSignInHelper.liveOf")(function* (threadId: ThreadId) {
    const { providerThreads } = yield* threads.getThreadRecords(threadId, ["providerThreads"]);
    for (const providerThread of providerThreads.toReversed()) {
      if (providerThread.providerSessionId === null) continue;
      const runtime = Option.getOrUndefined(yield* sessions.get(providerThread.providerSessionId));
      if (runtime?.mcpSignIn !== undefined) {
        return Option.some({ providerThread, mcpSignIn: runtime.mcpSignIn });
      }
    }
    return Option.none<LiveSignInSession>();
  });

  /** The provider's cheapest model, so the helper turn costs next to nothing. */
  const cheapModel = Effect.fn("HeliosSignInHelper.cheapModel")(function* (
    selection: ModelSelection,
  ) {
    const provider = (yield* providers.getProviders).find(
      (candidate) => candidate.instanceId === selection.instanceId,
    );
    const haiku = provider?.models.find((model) => model.slug.includes("haiku"));
    return haiku === undefined
      ? selection
      : { instanceId: selection.instanceId, model: haiku.slug };
  });

  const startHelperTurn = Effect.fn("HeliosSignInHelper.startHelperTurn")(function* (
    threadId: ThreadId,
    server: string,
  ) {
    const { thread } = yield* threads.getThreadRecords(threadId, []);
    const instanceId = thread.modelSelection.instanceId;
    const known = (yield* Ref.get(helpers)).get(instanceId);
    if (known !== undefined) {
      const live = yield* liveOf(known.threadId);
      if (Option.isSome(live)) return live.value;
    }
    const modelSelection = yield* cheapModel(thread.modelSelection);
    const commandId = CommandId.make(`helios-sign-in:${yield* newId()}`);
    const messageId = MessageId.make(`helios-sign-in:${yield* newId()}`);
    let helper = known;
    if (helper !== undefined) {
      yield* threads.sendToThread({
        projectId: helper.projectId,
        commandId,
        threadId: helper.threadId,
        messageId,
        text: HELPER_PROMPT,
        attachments: [],
        modelSelection,
        mode: "queue",
        freshContext: true,
        createdBy: "system",
        creationSource: "server",
      });
    } else {
      const launched = yield* launcher.launch({
        commandId,
        projectId: thread.projectId,
        title: "Helios sign-in",
        titleRenamed: true,
        modelSelection,
        runtimeMode: "approval-required",
        interactionMode: "default",
        workspaceStrategy: { type: "root" },
        initialMessage: { messageId, text: HELPER_PROMPT, attachments: [] },
        createdBy: "system",
        creationSource: "server",
      });
      helper = { threadId: launched.threadId, projectId: thread.projectId };
      for (const tag of HELPER_TAGS) {
        yield* threads.dispatch({
          type: "thread.tag.set",
          commandId: CommandId.make(`helios-sign-in:${yield* newId()}`),
          threadId: launched.threadId,
          tag,
          tagged: true,
        });
      }
      const stored = helper;
      yield* Ref.update(helpers, (map) => new Map(map).set(instanceId, stored));
    }
    yield* threads.waitForThread({
      projectId: helper.projectId,
      threadId: helper.threadId,
      timeoutMs: HELPER_TURN_TIMEOUT_MS,
    });
    const live = yield* liveOf(helper.threadId);
    if (Option.isNone(live)) {
      return yield* new ProviderMcpSignInError({
        server,
        detail: "The helper session did not stay open. Try again.",
      });
    }
    return live.value;
  });

  const liveSession = (threadId: ThreadId, server: string) =>
    lock
      .withPermits(1)(startHelperTurn(threadId, server))
      .pipe(
        Effect.catch((cause) =>
          Effect.logWarning("helios.sign-in-helper.failed", {
            threadId,
            server,
            cause:
              typeof cause === "object" && cause !== null && "_tag" in cause
                ? cause._tag
                : "unknown",
          }).pipe(
            Effect.andThen(
              Effect.fail(
                new ProviderMcpSignInError({
                  server,
                  detail: `Couldn't open an agent session to sign in to ${server}. Try again.`,
                }),
              ),
            ),
          ),
        ),
      );

  return HeliosSignInHelper.of({ liveSession });
});

export const layer = Layer.effect(HeliosSignInHelper, make);
