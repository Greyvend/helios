import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => async () => ({ _tag: "Success", value: null })) as never,
}));
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: () => EnvironmentId.make("environment"),
}));

import { render } from "../../test/render";
import "../index.css";
import { InboxCreateDialog, InboxDetailsDialog } from "./InboxDialogs";

it("saves a standalone to-do from the creation dialog", async () => {
  const save = vi.fn(async () => true);
  const close = vi.fn();
  await using _screen = await render(<InboxCreateDialog onSave={save} onClose={close} />);
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Review the estimate");
  await page.getByRole("textbox", { name: "Decision", exact: true }).fill("Accept the new rate?");
  await page
    .getByRole("textbox", { name: "Suggested actions, one per line" })
    .fill("Compare rates\nAsk for a breakdown");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(save).toHaveBeenCalledWith({
    title: "Review the estimate",
    decision: "Accept the new rate?",
    suggestions: ["Compare rates", "Ask for a breakdown"],
  });
  await expect.poll(() => close.mock.calls.length).toBe(1);
});

it("opens the owning thread to handle a live request", async () => {
  const open = vi.fn();
  const at = "2026-12-01T10:00:00Z";
  await using _screen = await render(
    <InboxDetailsDialog
      item={{
        id: "helios:request:thread",
        externalId: "thread",
        title: "Review a release",
        source: "helios",
        state: "open",
        tier: 1,
        who: null,
        quote: null,
        summary: "The release is ready.",
        action: "Review the approval in the thread.",
        url: "javascript:alert(1)",
        threadId: ThreadId.make("thread"),
        at,
        firstSeenAt: at,
        updatedAt: at,
        snoozedUntil: null,
      }}
      onClose={() => {}}
      onOpenThread={open}
      onState={() => {}}
    />,
  );
  await expect.element(page.getByText("The release is ready.")).toBeVisible();
  await expect.element(page.getByText("Review the approval in the thread.")).toBeVisible();
  await expect.element(page.getByRole("link", { name: "Open source" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Done" })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Open thread" }).click();
  expect(open).toHaveBeenCalledOnce();
});

it("answers a thread's ask with its number key", async () => {
  const reply = vi.fn(async () => true);
  const at = "2026-12-01T10:00:00Z";
  await using _screen = await render(
    <InboxDetailsDialog
      item={{
        id: "helios:ask:thread",
        externalId: "thread",
        title: "Pick a rollout",
        source: "helios",
        state: "open",
        tier: 1,
        who: null,
        quote: null,
        summary: "The **canary** is green.",
        decision: "Ship now?",
        suggestions: ["Ship it", "Wait a day"],
        url: null,
        threadId: ThreadId.make("thread"),
        at,
        firstSeenAt: at,
        updatedAt: at,
        snoozedUntil: null,
      }}
      onClose={() => {}}
      onOpenThread={() => {}}
      onReply={reply}
      onState={() => {}}
    />,
  );
  await expect.element(page.getByText("canary", { exact: true })).toBeVisible();
  await userEvent.keyboard("2");
  expect(reply).toHaveBeenCalledWith("Wait a day");
});
