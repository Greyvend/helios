import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

const newThread = vi.hoisted(() => vi.fn(async () => null));
vi.mock(import("~/state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useThreadShell: (() => ({ projectId: "project", title: "CJIS AI lead" })) as never,
}));
vi.mock(import("~/hooks/useHandleNewThread"), async (importOriginal) => ({
  ...(await importOriginal()),
  useNewThreadHandler: (() => newThread) as never,
}));

import { render } from "../../test/render";
import "../index.css";
import { StartThreadButton } from "./StartThreadButton";

it("opens a new thread in the same project whose composer links back to this one", async () => {
  const ref = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("thread-1") };
  await using screen = await render(<StartThreadButton threadRef={ref} />);
  await screen.getByRole("button", { name: "Start a thread from here" }).click();
  expect(newThread).toHaveBeenCalledWith(
    { environmentId: ref.environmentId, projectId: ProjectId.make("project") },
    { prompt: "From [CJIS AI lead](t3-thread://v2/env/thread-1):\n\n" },
  );
});
