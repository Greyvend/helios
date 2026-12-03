import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { expect, it, vi } from "vite-plus/test";

const navigate = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock(import("@tanstack/react-router"), async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: (() => navigate) as never,
}));

import { SidebarMenu, SidebarProvider } from "~/components/ui/sidebar";
import { render } from "../../test/render";
import "../index.css";
import { ActivityCenter } from "./ActivityCenter";
import { activityStore, clearActivity, recordThreadActivity } from "./activity";

const thread = {
  id: "thread-1",
  title: "CJIS AI lead",
  source: { tags: [] },
  latestRun: { runId: "run-1" },
} as unknown as EnvironmentThreadShell;

it("keeps closed notifications, counts the unread ones and opens their thread", async () => {
  clearActivity();
  recordThreadActivity({
    environmentId: "env",
    thread,
    kind: "completion",
    status: "ready",
    title: "Thread completed",
    viewing: false,
  });
  await using screen = await render(
    <SidebarProvider>
      <SidebarMenu>
        <ActivityCenter />
      </SidebarMenu>
    </SidebarProvider>,
  );
  await screen.getByRole("button", { name: "Activity: 1 unread" }).click();
  await screen.getByRole("button", { name: /Thread completed/ }).click();
  expect(navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: "env", threadId: "thread-1" },
  });
  expect(activityStore.snapshot().map(({ read }) => read)).toEqual([true]);
  await expect.element(screen.getByRole("button", { name: "Activity" })).toBeVisible();
});
