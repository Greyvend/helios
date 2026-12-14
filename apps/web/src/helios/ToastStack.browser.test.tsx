import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { ToastProvider, toastManager } from "~/components/ui/toast";
import { render } from "../../test/render";
import "../index.css";
import { activityStore, clearActivity, recordActivity } from "./activity";

const clearAll = () => page.getByRole("button", { name: /^Clear all/ });

it("keeps toast actions inside the desktop viewport's non-draggable area", async () => {
  toastManager.close();
  await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

  toastManager.add({
    type: "warning",
    title: "Input needed",
    actionProps: { children: "Open thread" },
    timeout: 0,
  });
  const action = page.getByRole("button", { name: "Open thread" });
  await expect.element(action).toBeVisible();

  const actionIsInsideViewport = () => {
    const button = action.element();
    const bounds = button.getBoundingClientRect();
    const viewport = button.closest('[data-slot="toast-viewport"]')!;
    const area = viewport.getBoundingClientRect();
    return (
      bounds.top >= area.top &&
      bounds.bottom <= area.bottom &&
      bounds.left >= area.left &&
      bounds.right <= area.right
    );
  };
  await expect.poll(actionIsInsideViewport).toBe(true);

  toastManager.add({ type: "info", title: "Helios rebuilt", timeout: 0 });
  await page.getByText("Helios rebuilt").click();
  await expect.element(action).toBeVisible();
  await expect.poll(actionIsInsideViewport).toBe(true);
});

it("puts Clear all on the top card, swaps it for that card's close on hover, and closes every toast", async () => {
  toastManager.close();
  clearActivity();
  recordActivity({ id: "done", kind: "completed", title: "Thread completed", detail: "A" });
  await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

  toastManager.add({ type: "info", title: "Only toast", timeout: 0 });
  await expect.element(page.getByText("Only toast")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Dismiss notification" })).toBeVisible();
  expect(document.querySelector("[data-slot=toast-clear-all]")).toBeNull();

  toastManager.add({ type: "info", title: "Helios rebuilt", timeout: 0 });
  toastManager.add({ type: "success", title: "Approval needed", timeout: 0 });
  await expect.element(clearAll()).toHaveAccessibleName("Clear all 3 notifications");
  const topCard = page.getByRole("dialog").filter({ hasText: "Approval needed" });
  await expect.element(topCard.getByText("3 notifications")).toBeVisible();

  await userEvent.hover(topCard.getByText("Approval needed"));
  await expect.element(clearAll()).not.toBeInTheDocument();
  await expect.element(topCard.getByRole("button", { name: "Dismiss notification" })).toBeVisible();
  await userEvent.unhover(topCard.getByText("Approval needed"));
  await userEvent.hover(document.body);
  await expect.element(clearAll()).toBeVisible();

  await clearAll().click();
  await expect.element(page.getByText("Only toast")).not.toBeInTheDocument();
  await expect.element(page.getByText("Approval needed")).not.toBeInTheDocument();
  await expect.element(page.getByText("Helios rebuilt")).not.toBeInTheDocument();
  expect(document.querySelector("[data-slot=toast-clear-all]")).toBeNull();
  expect(activityStore.snapshot().map(({ read }) => read)).toEqual([true]);
});

it("expands a stack on a click, not on hover, and folds it on a click outside or Escape", async () => {
  toastManager.close();
  await using _screen = await render(<ToastProvider>{null}</ToastProvider>);
  const viewport = () => document.querySelector("[data-slot=toast-viewport]")!;
  const expanded = () => viewport().hasAttribute("data-expanded");

  toastManager.add({ type: "info", title: "Lone toast", timeout: 0 });
  await userEvent.hover(page.getByText("Lone toast"));
  await expect.poll(expanded).toBe(true);
  toastManager.add({ type: "info", title: "Second toast", timeout: 0 });
  await expect.element(clearAll()).toBeVisible();
  await expect.poll(expanded).toBe(false);

  const topCard = page.getByRole("dialog").filter({ hasText: "Second toast" });
  await userEvent.hover(topCard.getByText("Second toast"));
  expect(expanded()).toBe(false);

  await topCard.getByText("Second toast").click();
  await expect.poll(expanded).toBe(true);
  await userEvent.hover(document.body);
  expect(expanded()).toBe(true);
  await userEvent.click(document.body);
  await expect.poll(expanded).toBe(false);

  await topCard.getByText("Second toast").click();
  await expect.poll(expanded).toBe(true);
  (document.activeElement as HTMLElement).blur();
  await userEvent.keyboard("{Escape}");
  await expect.poll(expanded).toBe(false);

  await userEvent.hover(document.body);
  await clearAll().click();
  expect(expanded()).toBe(false);
  await expect.element(page.getByText("Second toast")).not.toBeInTheDocument();
});
