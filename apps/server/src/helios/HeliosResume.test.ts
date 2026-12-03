import { assert, it } from "@effect/vitest";
import {
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2Run,
  RunAttemptId,
  RunId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import { heliosResumeDeclined } from "./HeliosResume.ts";

const attemptId = RunAttemptId.make("attempt:resume");
const run = (fields: Partial<OrchestrationV2Run> = {}) =>
  ({
    id: RunId.make("run:resume"),
    activeAttemptId: attemptId,
    requestedAt: DateTime.makeUnsafe(0),
    ...fields,
  }) as OrchestrationV2Run;
const reachedAgent = [
  { runAttemptId: attemptId, ordinal: 1 },
] as unknown as ReadonlyArray<OrchestrationV2ProviderTurn>;

it.effect("resumes a cut turn, but not a scheduled job's", () =>
  Effect.gen(function* () {
    assert.isFalse(yield* heliosResumeDeclined(run(), undefined, reachedAgent));
    assert.isTrue(
      yield* heliosResumeDeclined(run(), { scheduledTaskId: "scheduled-task:scan" }, reachedAgent),
    );
  }),
);

it.effect("resumes a thread once: a resume cut again within minutes stays stopped", () =>
  Effect.gen(function* () {
    const resume = run({ restartContinuationOfRunId: RunId.make("run:first") });
    yield* TestClock.adjust("1 minute");
    assert.isTrue(yield* heliosResumeDeclined(resume, undefined, reachedAgent));
    // A resume that never reached its agent did not run, so it may try again.
    assert.isFalse(yield* heliosResumeDeclined(resume, undefined, []));
    yield* TestClock.adjust("10 minutes");
    assert.isFalse(yield* heliosResumeDeclined(resume, undefined, reachedAgent));
  }),
);
