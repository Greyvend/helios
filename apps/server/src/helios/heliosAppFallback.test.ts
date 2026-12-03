import { expect, it } from "@effect/vitest";
import { McpAppRequestError, ThreadId, TurnItemId } from "@t3tools/contracts";
import type { McpAppReference } from "@t3tools/shared/mcpApp";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as HeliosSignInHelper from "./HeliosSignInHelper.ts";
import { heliosAppFallback } from "./heliosAppFallback.ts";

const input = { threadId: ThreadId.make("thread"), itemId: TurnItemId.make("item") };
const app = { server: "claude_ai_Slack" } as McpAppReference;
const resolveApp = () => Effect.succeed({ app });
const helperSession = {
  providerThread: { id: "helper-provider-thread" },
  mcpApps: { callTool: () => Effect.die("unused") },
} as unknown as HeliosSignInHelper.LiveAppSession;
const helper = Layer.mock(HeliosSignInHelper.HeliosSignInHelper)({
  liveAppSession: () => Effect.succeed(helperSession),
});
const failWith = (reason: McpAppRequestError["reason"]) =>
  Effect.fail(new McpAppRequestError({ threadId: input.threadId, reason }));

it.effect("a click on an app whose session ended runs through the helper session", () =>
  Effect.gen(function* () {
    const resolved = yield* failWith("session-stopped").pipe(
      heliosAppFallback(input, resolveApp),
      Effect.provide(helper),
    );
    expect(resolved.app).toBe(app);
    expect(resolved.providerThread).toBe(helperSession.providerThread);
  }),
);

it.effect("other failures, and a server without the helper, keep the original error", () =>
  Effect.gen(function* () {
    const refused = yield* failWith("tool-not-callable").pipe(
      heliosAppFallback(input, resolveApp),
      Effect.provide(helper),
      Effect.flip,
    );
    expect(refused.reason).toBe("tool-not-callable");
    const stopped = yield* failWith("session-stopped").pipe(
      heliosAppFallback(input, resolveApp),
      Effect.flip,
    );
    expect(stopped.reason).toBe("session-stopped");
  }),
);
