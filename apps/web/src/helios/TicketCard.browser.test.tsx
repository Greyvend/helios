import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({ answer: null as unknown, calls: 0 }));
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => async () => {
    state.calls += 1;
    return { _tag: "Success", value: state.answer };
  }) as never,
}));
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: () => EnvironmentId.make("environment"),
}));

import { render } from "../../test/render";
import "../index.css";
import ChatMarkdown from "../components/ChatMarkdown";

it("shows the ticket's title, status, assignee and last update on hover", async () => {
  state.answer = {
    status: "found",
    ticket: {
      id: "ABC-12",
      title: "Fix login on the dashboard",
      url: "https://linear.app/acme/issue/ABC-12",
      state: { name: "In Review", type: "started", color: "#0f783c" },
      assignee: "Sam Lee",
      team: "Platform",
      project: null,
      updatedAt: "2026-12-01T10:00:00.000Z",
      dueDate: null,
    },
  };
  await using screen = await render(<ChatMarkdown cwd="/tmp/project" text="Next is ABC-12." />);
  const link = screen.getByRole("link", { name: /ABC-12/ });
  await expect.element(link).toHaveAttribute("href", "https://linear.app/revdotcom/issue/ABC-12");

  await userEvent.hover(link);
  await expect.element(page.getByText("Fix login on the dashboard")).toBeVisible();
  await expect.element(page.getByText("In Review")).toBeVisible();
  await expect.element(page.getByText("Sam Lee")).toBeVisible();
  await expect.element(page.getByText(/updated/)).toBeVisible();
  expect(getComputedStyle(link.element()).backgroundImage).toBe("none");
  await page.screenshot({ path: "__screenshots__/ticket-card.png" });
});

it("offers to connect Linear when no key is saved", async () => {
  state.answer = { status: "not-connected" };
  await using screen = await render(<ChatMarkdown cwd="/tmp/project" text="See XYZ-7." />);
  await userEvent.hover(screen.getByRole("link", { name: /XYZ-7/ }));
  await expect.element(page.getByText("Connect Linear to see this ticket")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Open Issue trackers" })).toBeVisible();
});

it("says why a ticket couldn't load", async () => {
  state.answer = { status: "failed", reason: "Linear refused the saved API key." };
  await using screen = await render(<ChatMarkdown cwd="/tmp/project" text="See QRS-9." />);
  await userEvent.hover(screen.getByRole("link", { name: /QRS-9/ }));
  await expect.element(page.getByText("Couldn't load this ticket")).toBeVisible();
  await expect.element(page.getByText("Linear refused the saved API key.")).toBeVisible();
});
