import { MessageId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { TimelineEntry } from "~/session-logic";
import { rewindTargetsAfterResponses } from "./rewindAfterResponse";

const entry = (id: string, role: "user" | "assistant", inputIntent?: string) =>
  ({
    id,
    kind: "message",
    createdAt: "2026-12-09T10:00:00Z",
    message: { id: MessageId.make(id), role, ...(inputIntent ? { inputIntent } : {}) },
  }) as unknown as TimelineEntry;

describe("rewindTargetsAfterResponses", () => {
  it("pairs a response with the next turn message, skips steers, and stops at a gap", () => {
    const entries = [
      entry("u1", "user", "turn_start"),
      entry("a1", "assistant"),
      entry("s1", "user", "steer"),
      entry("u2", "user", "turn_start"),
      entry("a2", "assistant"),
      entry("u3", "user", "turn_start"),
      entry("a3", "assistant"),
      entry("u4", "user", "turn_start"),
      entry("a4", "assistant"),
    ];
    const revert = new Map([
      [MessageId.make("u2"), 1],
      [MessageId.make("u4"), 3],
    ]);
    const targets = rewindTargetsAfterResponses(entries, revert, new Set(["a1", "a2", "a3", "a4"]));
    expect(Object.fromEntries(targets)).toEqual({
      a1: { turnCount: 1, messageId: "u2" },
      a3: { turnCount: 3, messageId: "u4" },
    });
  });
});
