// @effect-diagnostics nodeBuiltinImport:off - the swap must outlive this server, so it runs in a detached shell.
// @effect-diagnostics globalTimersInEffect:off - the quit signal waits a moment so the RPC reply gets out first.
// `vp run helios:rebuild` stages a new Helios.app and `ready.json` in `<T3 home>/updates`. The
// desktop app's server reports it, and on Restart hands the swap to a shell that outlives the app.
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";

import {
  HeliosAppUpdate,
  HeliosInboxError,
  type HeliosAppUpdateApplyInput,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";

const decodeReady = Schema.decodeUnknownEffect(Schema.fromJsonString(HeliosAppUpdate));

/** `/Applications/Helios.app` when this server runs inside a packaged macOS app, else null. */
export const appBundleOf = (execPath: string) =>
  /^(.+?\.app)\/Contents\/MacOS\/[^/]+$/.exec(execPath)?.[1] ?? null;

// Waits for the app to exit (up to a minute; a cancelled quit leaves the update staged), keeps the
// old bundle beside the staged one for a manual rollback, and reopens whichever bundle is in place.
const SWAP_SCRIPT = `
pid=$1; bundle=$2; dir=$3
i=0
while kill -0 "$pid" 2>/dev/null; do
  sleep 0.2; i=$((i + 1))
  [ "$i" -gt 300 ] && exit 1
done
rm -rf "$dir/previous.app"
if mv "$bundle" "$dir/previous.app"; then
  if mv "$dir/Helios.app" "$bundle"; then
    mv -f "$dir/ready.json" "$dir/installed.json"
  else
    mv "$dir/previous.app" "$bundle"
  fi
fi
open "$bundle"
`;

export const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const bundle = appBundleOf(process.execPath);
  const dir = path.join(config.baseDir, "updates");
  const readyPath = path.join(dir, "ready.json");

  const pending = Effect.gen(function* () {
    if (bundle === null) return null;
    const raw = yield* fs.readFileString(readyPath);
    const ready = yield* decodeReady(raw);
    return (yield* fs.exists(path.join(dir, "Helios.app"))) ? ready : null;
  }).pipe(Effect.orElseSucceed(() => null));

  const changes: Stream.Stream<void> =
    bundle === null
      ? Stream.empty
      : Stream.unwrap(
          fs.makeDirectory(dir, { recursive: true }).pipe(
            Effect.as(
              fs.watch(dir).pipe(
                Stream.filter((event) => path.basename(event.path) === "ready.json"),
                Stream.map(() => undefined),
              ),
            ),
          ),
        ).pipe(Stream.catch(() => Stream.empty));

  const apply = Effect.fn("HeliosAppUpdate.apply")(function* (input: HeliosAppUpdateApplyInput) {
    const fail = (message: string) => Effect.fail(new HeliosInboxError({ message }));
    if (bundle === null) return yield* fail("Restart to update works only in the Helios app.");
    const ready = yield* pending;
    if (ready === null || ready.commit !== input.commit) {
      return yield* fail("That Helios build is no longer waiting. Rebuild and try again.");
    }
    const appPid = process.ppid;
    const parent = yield* Effect.try({
      try: () =>
        NodeChildProcess.execFileSync("ps", ["-o", "comm=", "-p", String(appPid)], {
          encoding: "utf8",
        }).trim(),
      catch: (cause) => new HeliosInboxError({ message: "Could not find the Helios app.", cause }),
    });
    // Only the app's own main process gets the quit signal, never a dev runner or a shell.
    if (!parent.startsWith(`${bundle}/Contents/MacOS/`)) {
      return yield* fail("Restart to update works only in the Helios app.");
    }
    yield* Effect.try({
      try: () => {
        NodeChildProcess.spawn(
          "/bin/sh",
          ["-c", SWAP_SCRIPT, "helios-update", String(appPid), bundle, dir],
          {
            detached: true,
            stdio: "ignore",
            // `open` hands its environment to the app; ELECTRON_RUN_AS_NODE would start it as Node.
            env: { HOME: NodeOS.homedir(), PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
          },
        ).unref();
        setTimeout(() => process.kill(appPid, "SIGTERM"), 300);
      },
      catch: (cause) => new HeliosInboxError({ message: "Could not restart Helios.", cause }),
    });
  });

  return { pending, changes, apply };
});
