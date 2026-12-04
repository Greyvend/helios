import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { ToastProvider, toastManager } from "~/components/ui/toast";
import { render } from "../../test/render";
import "../index.css";
import { keepOnClearAll } from "./ToastStackHeader";
import { activityStore, clearActivity, recordActivity } from "./activity";

it("clears a stack of toasts at once, keeps the Restart toast and marks the bell read", async () => {
  clearActivity();
  recordActivity({ id: "done", kind: "completed", title: "Thread completed", detail: "A" });
  await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

  toastManager.add({ type: "info", title: "Only toast", timeout: 0 });
  await expect.element(page.getByText("Only toast")).toBeVisible();
  expect(document.querySelector("[data-slot=toast-stack-header]")).toBeNull();

  keepOnClearAll(toastManager.add({ type: "info", title: "Helios rebuilt", timeout: 0 }));
  toastManager.add({ type: "success", title: "Thread completed", timeout: 0 });
  await expect.element(page.getByText("3 notifications")).toBeVisible();

  await page.getByRole("button", { name: "Clear all" }).click();
  await expect.element(page.getByText("Only toast")).not.toBeInTheDocument();
  await expect.element(page.getByText("Helios rebuilt")).toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Clear all" })).not.toBeInTheDocument();
  expect(activityStore.snapshot().map(({ read }) => read)).toEqual([true]);
});
