import type { McpAppRequestError, ThreadId, TurnItemId } from "@t3tools/contracts";
import type { McpAppReference } from "@t3tools/shared/mcpApp";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as HeliosSignInHelper from "./HeliosSignInHelper.ts";

interface AppInput {
  readonly threadId: ThreadId;
  readonly itemId: TurnItemId;
}

type ResolvedApp = HeliosSignInHelper.LiveAppSession & { readonly app: McpAppReference };

/**
 * When an MCP app's own session has ended, its tool call runs on the helper session instead. The
 * app keeps its own server, so the caller's callable-tool check still applies. Only clicks use
 * this: an app view that merely renders never starts a helper turn.
 */
export const heliosAppFallback =
  (
    input: AppInput,
    resolveApp: (
      input: AppInput,
    ) => Effect.Effect<{ readonly app: McpAppReference }, McpAppRequestError>,
  ) =>
  <R>(resolved: Effect.Effect<ResolvedApp, McpAppRequestError, R>) =>
    resolved.pipe(
      Effect.catchIf(
        (error) => error.reason === "session-stopped",
        (error) =>
          Effect.gen(function* () {
            const helper = yield* Effect.serviceOption(HeliosSignInHelper.HeliosSignInHelper);
            if (Option.isNone(helper)) return yield* error;
            const { app } = yield* resolveApp(input);
            const live = yield* helper.value.liveAppSession(input.threadId);
            return { app, ...live };
          }),
      ),
    );
