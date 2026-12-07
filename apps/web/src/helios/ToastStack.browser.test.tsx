import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { ToastProvider, toastManager } from "~/components/ui/toast";
import { render } from "../../test/render";
import "../index.css";
import { keepOnClearAll } from "./ToastStack";
import { activityStore, clearActivity, recordActivity } from "./activity";

const clearAll = () => page.getByRole("button", { name: /^Clear all/ });

it("puts Clear all on the top card, swaps it for that card's close on hover, and keeps Restart", async () => {
  clearActivity();
  recordActivity({ id: "done", kind: "completed", title: "Thread completed", detail: "A" });
  await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

  toastManager.add({ type: "info", title: "Only toast", timeout: 0 });
  await expect.element(page.getByText("Only toast")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Dismiss notification" })).toBeVisible();
  expect(document.querySelector("[data-slot=toast-clear-all]")).toBeNull();

  keepOnClearAll(toastManager.add({ type: "info", title: "Helios rebuilt", timeout: 0 }));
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
  await expect.element(page.getByText("Helios rebuilt")).toBeInTheDocument();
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
