import type { MessageId } from "@t3tools/contracts";

import type { TimelineEntry } from "~/session-logic";

/** Rewinding to just after a response reverts the turn of the next message Serge sent. */
export interface RewindAfter {
  readonly turnCount: number;
  readonly messageId: MessageId;
}

/**
 * Pairs each final response with the next turn-starting message that can be reverted. A turn
 * message with no revert target (a history gap, a running turn) leaves the responses before it
 * without one, so a rewind never drops more than the turns after that response.
 */
export function rewindTargetsAfterResponses(
  entries: ReadonlyArray<TimelineEntry>,
  revertTurnCountByUserMessageId: ReadonlyMap<MessageId, number>,
  terminalAssistantMessageIds: ReadonlySet<string>,
): Map<MessageId, RewindAfter> {
  const targets = new Map<MessageId, RewindAfter>();
  let pending: MessageId[] = [];
  for (const entry of entries) {
    if (entry.kind !== "message") continue;
    const { message } = entry;
    if (message.role === "assistant") {
      if (terminalAssistantMessageIds.has(message.id)) pending.push(message.id);
      continue;
    }
    if (message.role !== "user") continue;
    if (message.inputIntent !== "turn_start" && message.inputIntent !== "queued_turn") continue;
    const turnCount = revertTurnCountByUserMessageId.get(message.id);
    if (turnCount !== undefined) {
      for (const id of pending) targets.set(id, { turnCount, messageId: message.id });
    }
    pending = [];
  }
  return targets;
}

export const sameRewindAfter = (a: RewindAfter | undefined, b: RewindAfter | undefined) =>
  a?.turnCount === b?.turnCount && a?.messageId === b?.messageId;
