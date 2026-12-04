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
