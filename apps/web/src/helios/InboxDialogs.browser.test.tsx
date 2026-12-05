import { ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import "../index.css";
import { InboxCreateDialog, InboxDetailsDialog } from "./InboxDialogs";

it("saves a standalone to-do from the creation dialog", async () => {
  const save = vi.fn(async () => true);
  const close = vi.fn();
  await using screen = await render(<InboxCreateDialog onSave={save} onClose={close} />);
  await screen.getByRole("textbox", { name: "Title", exact: true }).fill("Review the estimate");
  await screen.getByRole("textbox", { name: "Decision", exact: true }).fill("Accept the new rate?");
  await screen
    .getByRole("textbox", { name: "Suggested actions, one per line" })
    .fill("Compare rates\nAsk for a breakdown");
  await screen.getByRole("button", { name: "Save", exact: true }).click();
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
  await using screen = await render(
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
  await expect.element(screen.getByText("The release is ready.")).toBeVisible();
  await expect.element(screen.getByText("Review the approval in the thread.")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "Open source" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Done" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Open thread" }).click();
  expect(open).toHaveBeenCalledOnce();
});
