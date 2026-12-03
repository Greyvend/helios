import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

const shell = vi.hoisted(() => ({ tags: [] as Array<string> }));
vi.mock(import("~/state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useThreadShell: (() => ({ source: { tags: shell.tags } })) as never,
  readThreadShell: (() => ({ source: { tags: shell.tags } })) as never,
}));
vi.mock(import("~/state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: () => true,
  readEnvironmentScope: () => true,
}));
vi.mock(import("~/hooks/useThreadActionMenu"), () => ({
  useThreadActionMenu: () => ({ openMenu: () => {}, closeMenu: () => {}, readMenu: () => null }),
}));

import { render } from "../../test/render";
import "../index.css";
import { HeliosChatHeader } from "./HeliosChatHeader";
import { isLockedThread, lockOrchestrator } from "./orchestratorLock";

const header = (title: string) => (
  <div style={{ display: "flex", width: 700 }}>
    <HeliosChatHeader
      activeThreadEnvironmentId={EnvironmentId.make("environment")}
      activeThreadId={ThreadId.make("thread")}
      activeThreadTitle={title}
      isServerThread
      activeProject={null}
      parentThreadLink={null}
      onOpenThread={() => {}}
      rightPanelOpen={false}
      onNewThreadInProject={() => {}}
    />
  </div>
);

it.each([
  ["a short title", "Fix login"],
  ["a very long title", "Fix the login redirect loop ".repeat(12)],
])("the rename field hugs %s and stays inside the header", async (_case, title) => {
  shell.tags = [];
  await using screen = await render(header(title));
  await screen.getByRole("button", { name: `Thread actions for ${title}` }).dblClick();
  const input = screen.getByRole("textbox", { name: "Thread title" }).element();
  const breadcrumb = screen.getByRole("navigation").element();
  const width = input.getBoundingClientRect().width;
  expect(width).toBeLessThanOrEqual(breadcrumb.getBoundingClientRect().width);
  if (title.length < 20) expect(width).toBeLessThan(150);
});

it("shows nothing above the orchestrator's chat", async () => {
  shell.tags = ["helios:orchestrator"];
  await using screen = await render(header("Orchestrator"));
  await expect.element(screen.getByText("Orchestrator")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("navigation")).not.toBeInTheDocument();
});

it("thread actions leave the orchestrator alone and still reach other threads", async () => {
  const archive = vi.fn(async (_ref: unknown) => "archived");
  const actions = lockOrchestrator({ archiveThread: archive, markThreadUnread: archive });
  const ref = { environmentId: EnvironmentId.make("environment"), threadId: ThreadId.make("t") };

  shell.tags = ["helios:orchestrator"];
  expect(isLockedThread(ref)).toBe(true);
  await actions.archiveThread(ref);
  expect(archive).not.toHaveBeenCalled();

  shell.tags = [];
  expect(await actions.archiveThread(ref)).toBe("archived");
  expect(archive).toHaveBeenCalledOnce();
});
