import { McpAppRequestError, ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { expect, it } from "vite-plus/test";

import { toolInfoForClick } from "./mcpAppClick";

const failure = (reason: McpAppRequestError["reason"]) => ({
  _tag: "Failure" as const,
  cause: Cause.fail(new McpAppRequestError({ threadId: ThreadId.make("thread"), reason })),
});

it("treats a tool on an ended session as one that writes, so the host asks before calling", () => {
  expect(toolInfoForClick(failure("session-stopped"))).toEqual({
    _tag: "Success",
    value: { callable: true, readOnly: false },
  });
});

it("keeps every other answer as it was", () => {
  const refused = failure("tool-not-callable");
  expect(toolInfoForClick(refused)).toBe(refused);
  const known = { _tag: "Success" as const, value: { callable: false, readOnly: true } };
  expect(toolInfoForClick(known)).toBe(known);
});
