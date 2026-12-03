import { describe, expect, it } from "@effect/vitest";
import { ThreadId, type TerminalEvent } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as TerminalManager from "../terminal/Manager.ts";
import {
  commandOutput,
  HeliosTerminalRun,
  layer,
  plainTerminalText,
  terminalRunReport,
} from "./HeliosTerminalRun.ts";

describe("terminal run report", () => {
  it("drops colors and keeps the last state of a redrawn line", () => {
    expect(plainTerminalText("\u001b[32mok\u001b[0m\r\n10%\r50%\r100%\n")).toBe("ok\n100%\n");
  });

  it("keeps what the command printed, without the prompts around it", () => {
    const raw =
      "Last login: today\r\n~/repo % \u001b[1maws sts get-caller-identity\u001b[0m\r\n" +
      '{\r\n  "Account": "1234"\r\n}\r\n~/repo % ';
    expect(commandOutput(raw, "aws sts get-caller-identity")).toEqual({
      text: '{\n  "Account": "1234"\n}',
      cut: false,
    });
  });

  it("keeps the tail of long output and says it was cut", () => {
    const lines = Array.from({ length: 250 }, (_, index) => `line ${index}`);
    const output = commandOutput(`% seq\r\n${lines.join("\r\n")}\r\n% `, "seq");
    expect(output.cut).toBe(true);
    expect(output.text.split("\n")).toHaveLength(200);
    expect(output.text.endsWith("line 249")).toBe(true);
  });

  it("tells the thread the command came from Serge's click, with its exit code", () => {
    const text = terminalRunReport({
      command: "ls ```",
      cwd: "/repo",
      output: { text: "a\nb", cut: false },
      ending: { type: "exited", exitCode: 2, exitSignal: null },
    });
    expect(text).toContain("Serge clicked Run");
    expect(text).toContain("You did not run it");
    expect(text).toContain("````sh\nls ```\n````");
    expect(text).toContain("exited with code 2");
    expect(
      terminalRunReport({
        command: "cd x",
        cwd: null,
        output: { text: "", cut: false },
        ending: { type: "closed" },
      }),
    ).toContain("closed the terminal before the command finished");
  });
});

it.effect("types exit only after the program ends, then reports its exit code", () =>
  Effect.gen(function* () {
    let emit: (event: TerminalEvent) => Effect.Effect<void> = () => Effect.void;
    const writes: Array<string> = [];
    const sent: Array<string> = [];
    const terminals = Layer.mock(TerminalManager.TerminalManager)({
      subscribe: (listener) =>
        Effect.sync(() => {
          emit = listener;
          return () => {};
        }),
      listMetadata: Effect.succeed([]),
      write: (input) => Effect.sync(() => void writes.push(input.data)),
    });
    const threads = Layer.mock(ThreadManagement.ThreadManagementService)({
      dispatch: (command) =>
        Effect.sync(() => {
          if (command.type === "message.dispatch") sent.push(command.text);
          return undefined as never;
        }),
    });
    yield* Effect.gen(function* () {
      const runs = yield* HeliosTerminalRun;
      const threadId = ThreadId.make("thread:run");
      const base = { threadId, terminalId: "term-1" };
      yield* runs.watch({ ...base, command: "make test" });
      yield* emit({ ...base, type: "output", data: "% make test\r\nok\r\n% " });
      yield* emit({ ...base, type: "activity", hasRunningSubprocess: true, label: "make" });
      expect(writes).toEqual([]);
      yield* emit({ ...base, type: "activity", hasRunningSubprocess: false, label: "zsh" });
      expect(writes).toEqual([" exit\r"]);
      yield* emit({ ...base, type: "exited", exitCode: 3, exitSignal: null });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toContain("exited with code 3");
      expect(sent[0]).toContain("ok");
    }).pipe(Effect.provide(layer.pipe(Layer.provide(Layer.merge(terminals, threads)))));
  }),
);
