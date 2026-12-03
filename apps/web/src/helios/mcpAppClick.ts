import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { McpAppRequestError, type McpAppToolInfo } from "@t3tools/contracts";
import type { Cause } from "effect";
import * as Schema from "effect/Schema";

const isAppRequestError = Schema.is(McpAppRequestError);

type ToolInfoResult =
  | { readonly _tag: "Success"; readonly value: McpAppToolInfo }
  | { readonly _tag: "Failure"; readonly cause: Cause.Cause<unknown> };

/**
 * A click on an MCP app whose agent session has ended. Helios's server runs the call through a
 * helper session and checks there that the app may call the tool, so the host only has to treat
 * the tool as one that writes and ask first.
 */
export function toolInfoForClick<Result extends ToolInfoResult>(
  result: Result,
): Result | { readonly _tag: "Success"; readonly value: McpAppToolInfo } {
  if (result._tag === "Success") return result;
  const error = squashAtomCommandFailure(result);
  return isAppRequestError(error) && error.reason === "session-stopped"
    ? { _tag: "Success", value: { callable: true, readOnly: false } }
    : result;
}
