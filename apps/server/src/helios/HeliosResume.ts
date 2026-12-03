import {
  latestProviderTurnForAttempt,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2Run,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

const LOOP_WINDOW_MS = 5 * 60 * 1_000;
const STAGGER_MS = 2_000;
let nextStartAt = 0;

/**
 * Helios resumes a thread a restart cut short at most once: never a scheduled job (its next run
 * replaces it), never a resume that already reached its agent and was cut again within minutes.
 * Resumes start a couple of seconds apart so a restart does not wake every agent at once.
 */
export const heliosResumeDeclined = Effect.fn("HeliosResume.declined")(function* (
  source: OrchestrationV2Run,
  message: { readonly scheduledTaskId?: unknown } | undefined,
  providerTurns: ReadonlyArray<OrchestrationV2ProviderTurn>,
) {
  if (message?.scheduledTaskId !== undefined) return true;
  if (
    source.restartContinuationOfRunId !== undefined &&
    latestProviderTurnForAttempt(providerTurns, source.activeAttemptId) !== undefined &&
    DateTime.toEpochMillis(yield* DateTime.now) - DateTime.toEpochMillis(source.requestedAt) <
      LOOP_WINDOW_MS
  )
    return true;
  // Wall-clock time and a real timer on purpose: a test clock would park every later resume.
  // @effect-diagnostics-next-line globalDateInEffect:off
  const now = Date.now();
  const startAt = Math.max(now, nextStartAt);
  nextStartAt = startAt + STAGGER_MS;
  if (startAt > now) {
    yield* Effect.callback<void>((resume) => {
      // @effect-diagnostics-next-line globalTimersInEffect:off
      const timer = setTimeout(() => resume(Effect.void), startAt - now);
      return Effect.sync(() => clearTimeout(timer));
    });
  }
  return false;
});
