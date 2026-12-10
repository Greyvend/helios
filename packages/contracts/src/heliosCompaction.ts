import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { ProviderInstanceId } from "./providerInstance.ts";
import { ClaudeSettings, type ServerSettings } from "./settings.ts";

const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);

/**
 * Context size below which nothing suggests, asks for or runs a compaction: the instance's
 * Auto-compact after, when it is set above `floor`, else `floor`. A compaction suggested before
 * the point Serge chose for automatic compaction contradicts that choice.
 */
export const heliosCompactionMinTokens = (
  settings: Pick<ServerSettings, "providerInstances">,
  instanceId: ProviderInstanceId,
  floor: number,
): number => {
  const instance = Object.hasOwn(settings.providerInstances, instanceId)
    ? settings.providerInstances[instanceId]
    : undefined;
  const window = decodeClaudeSettings(instance?.config ?? {}).pipe(
    Option.map((config) => Number(config.autoCompactWindow)),
    Option.getOrElse(() => 0),
  );
  return window > floor ? window : floor;
};
