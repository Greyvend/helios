import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({ pinnedAt: null as string | null }));
const actions = vi.hoisted(() => ({ pinThread: vi.fn(), unpinThread: vi.fn() }));
vi.mock(import("~/state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useThreadShell: (() => ({ pinnedAt: state.pinnedAt })) as never,
}));
vi.mock(import("~/hooks/useThreadActions"), () => ({
  useThreadActions: (() => actions) as never,
}));

import { render } from "../../test/render";
import "../index.css";
import { HeaderStar } from "./HeaderStar";

const ref = { environmentId: EnvironmentId.make("environment"), threadId: ThreadId.make("t") };

it("stars a thread that isn't starred", async () => {
  state.pinnedAt = null;
  await using screen = await render(<HeaderStar threadRef={ref} />);
  const star = screen.getByRole("button", { name: "Star" });
  await expect.element(star).toHaveAttribute("aria-pressed", "false");
  await star.click();
  expect(actions.pinThread).toHaveBeenCalledWith(ref);
});

it("shows a starred thread filled in, and unstars it", async () => {
  state.pinnedAt = "2026-12-03T22:00:00.000Z";
  await using screen = await render(<HeaderStar threadRef={ref} />);
  const star = screen.getByRole("button", { name: "Unstar" });
  await expect.element(star).toHaveAttribute("aria-pressed", "true");
  await star.click();
  expect(actions.unpinThread).toHaveBeenCalledWith(ref);
});
