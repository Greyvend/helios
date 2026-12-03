import {
  CommandId,
  type HeliosTerminalRunInput,
  MessageId,
  type TerminalEvent,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as TerminalManager from "../terminal/Manager.ts";

const KEPT_OUTPUT_CHARS = 64_000;
const REPORTED_LINES = 200;
const REPORTED_CHARS = 12_000;
// A shell builtin, or a command quicker than the subprocess poll, never shows as running.
const QUICK_COMMAND_GRACE = "3 seconds";

interface Watch {
  readonly command: string;
  readonly cwd: string | null;
  output: string;
  sawRunning: boolean;
  exiting: boolean;
}

const ESCAPES =
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

/** Terminal output as plain lines: no colors or cursor moves, and a `\r` redraw keeps its last state. */
export function plainTerminalText(raw: string): string {
  return raw
    .replace(ESCAPES, "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r") + 1).replace(CONTROLS, ""))
    .join("\n");
}

/** What the command printed: after the line that echoed it, without the prompt that followed. */
export function commandOutput(
  raw: string,
  command: string,
): { readonly text: string; readonly cut: boolean } {
  const lines = plainTerminalText(raw).split("\n");
  const firstCommandLine = command.split("\n")[0]!.trim();
  const echoed = lines.findLastIndex((line) => line.includes(firstCommandLine));
  const commandLines = command.split("\n").length;
  let body = echoed === -1 ? lines : lines.slice(echoed + commandLines);
  // The shell prints its next prompt without a newline once the command is done.
  if (body.length > 0 && !raw.endsWith("\n")) body = body.slice(0, -1);
  while (body.length > 0 && body[0]!.trim() === "") body = body.slice(1);
  while (body.length > 0 && body.at(-1)!.trim() === "") body = body.slice(0, -1);
  let cut = body.length > REPORTED_LINES;
  let text = body.slice(-REPORTED_LINES).join("\n");
  if (text.length > REPORTED_CHARS) {
    text = text.slice(-REPORTED_CHARS);
    cut = true;
  }
  return { text, cut };
}

const fenced = (text: string, language = "") => {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${text}\n${fence}`;
};

export function terminalRunReport(input: {
  readonly command: string;
  readonly cwd: string | null;
  readonly output: { readonly text: string; readonly cut: boolean };
  readonly ending:
    | {
        readonly type: "exited";
        readonly exitCode: number | null;
        readonly exitSignal: number | null;
      }
    | { readonly type: "closed" }
    | { readonly type: "quick" };
}): string {
  const where = input.cwd === null ? "" : ` in \`${input.cwd}\``;
  const lines = [
    `Serge clicked Run on a command from your message, and it ran in his terminal${where}. You did not run it; this is its result.`,
    fenced(input.command, "sh"),
  ];
  const { ending } = input;
  lines.push(
    ending.type === "closed"
      ? "He closed the terminal before the command finished, so it has no exit code."
      : ending.type === "quick"
        ? "It finished within a few seconds without starting a program (a shell builtin, or too quick to see), so its exit code is unknown."
        : ending.exitCode !== null
          ? `It exited with code ${ending.exitCode}.`
          : ending.exitSignal !== null
            ? `It was stopped by signal ${ending.exitSignal}.`
            : "It ended without an exit code.",
  );
  if (input.output.text === "") {
    lines.push("It printed nothing.");
  } else {
    lines.push(
      input.output.cut
        ? `Its output, last ${REPORTED_LINES} lines at most (earlier output was cut):`
        : "Its output:",
      fenced(input.output.text),
    );
  }
  return lines.join("\n\n");
}

export class HeliosTerminalRun extends Context.Service<
  HeliosTerminalRun,
  {
    /** Follows a code-block command in its own terminal and tells the thread how it ended. */
    readonly watch: (input: HeliosTerminalRunInput) => Effect.Effect<void>;
  }
>()("t3/helios/HeliosTerminalRun") {}

const make = Effect.gen(function* () {
  const terminals = yield* TerminalManager.TerminalManager;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const scope = yield* Effect.scope;
  const watches = new Map<string, Watch>();
  const keyOf = (event: { readonly threadId: string; readonly terminalId: string }) =>
    `${event.threadId}\u0000${event.terminalId}`;

  // The run's terminal holds only this command, so its shell exits with the command's status.
  // Only once its program has ended: typed any sooner, `exit` would go to the program's input.
  const askShellToExit = (event: TerminalEvent, watch: Watch) => {
    if (watch.exiting) return Effect.void;
    watch.exiting = true;
    return terminals
      .write({ threadId: event.threadId, terminalId: event.terminalId, data: " exit\r" })
      .pipe(Effect.ignore);
  };

  const report = (
    event: { readonly threadId: string; readonly terminalId: string },
    watch: Watch,
    ending: Parameters<typeof terminalRunReport>[0]["ending"],
  ) =>
    threads
      .dispatch({
        type: "message.dispatch",
        commandId: CommandId.make(`helios:terminal-run:${event.threadId}:${event.terminalId}`),
        threadId: event.threadId as HeliosTerminalRunInput["threadId"],
        messageId: MessageId.make(
          `message:helios-terminal-run:${event.threadId}:${event.terminalId}`,
        ),
        text: terminalRunReport({
          command: watch.command,
          cwd: watch.cwd,
          output: commandOutput(watch.output, watch.command),
          ending,
        }),
        attachments: [],
        dispatchMode: { type: "queue_after_active" },
        createdBy: "user",
        creationSource: "web",
      })
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("helios.terminal-run.report-failed", {
            threadId: event.threadId,
            cause,
          }),
        ),
      );

  const onEvent = (event: TerminalEvent) =>
    Effect.suspend(() => {
      const key = keyOf(event);
      const watch = watches.get(key);
      if (watch === undefined) return Effect.void;
      switch (event.type) {
        case "output":
          if (!watch.exiting) watch.output = (watch.output + event.data).slice(-KEPT_OUTPUT_CHARS);
          return Effect.void;
        case "activity":
          if (event.hasRunningSubprocess) watch.sawRunning = true;
          else if (watch.sawRunning) return askShellToExit(event, watch);
          return Effect.void;
        case "exited":
          watches.delete(key);
          return report(event, watch, {
            type: "exited",
            exitCode: event.exitCode,
            exitSignal: event.exitSignal,
          });
        case "closed":
          watches.delete(key);
          return report(event, watch, { type: "closed" });
        default:
          return Effect.void;
      }
    });
  const unsubscribe = yield* terminals.subscribe(onEvent);
  yield* Effect.addFinalizer(() => Effect.sync(unsubscribe));

  // Nothing is typed here: a command that never showed a program may still be reading input.
  const finishIfQuick = Effect.fn("HeliosTerminalRun.finishIfQuick")(function* (
    input: HeliosTerminalRunInput,
  ) {
    const key = keyOf(input);
    const watch = watches.get(key);
    if (watch === undefined || watch.sawRunning || watch.exiting) return;
    const summary = (yield* terminals.listMetadata).find(
      (terminal) =>
        terminal.threadId === input.threadId && terminal.terminalId === input.terminalId,
    );
    if (summary === undefined || summary.hasRunningSubprocess) return;
    watches.delete(key);
    yield* report(input, watch, { type: "quick" });
  });

  const watch = Effect.fn("HeliosTerminalRun.watch")(function* (input: HeliosTerminalRunInput) {
    const summary = (yield* terminals.listMetadata).find(
      (terminal) =>
        terminal.threadId === input.threadId && terminal.terminalId === input.terminalId,
    );
    watches.set(keyOf(input), {
      command: input.command,
      cwd: summary?.cwd ?? null,
      output: "",
      sawRunning: false,
      exiting: false,
    });
    yield* finishIfQuick(input).pipe(
      Effect.delay(QUICK_COMMAND_GRACE),
      Effect.ignore,
      Effect.forkIn(scope),
    );
  });

  return HeliosTerminalRun.of({ watch });
});

export const layer = Layer.effect(HeliosTerminalRun, make);
