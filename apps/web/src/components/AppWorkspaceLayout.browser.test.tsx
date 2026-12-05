import { userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import { AppWorkspaceLayout } from "./AppWorkspaceLayout";

it("ignores a saved open sidebar and does not intercept its old shortcut", async () => {
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
  localStorage.setItem("chat_thread_sidebar_open", "true");
  try {
    const onKeyDown = vi.fn();
    await using screen = await render(
      <AppWorkspaceLayout>
        <button type="button" onKeyDown={onKeyDown}>
          Workspace
        </button>
      </AppWorkspaceLayout>,
    );
    await screen.getByRole("button", { name: "Workspace" }).click();
    await userEvent.keyboard("{Control>}b{/Control}");
    expect(onKeyDown).toHaveBeenCalledWith(
      expect.objectContaining({ key: "b", defaultPrevented: false }),
    );
    expect(screen.container.querySelector("[data-app-sidebar], [data-sidebar-control]")).toBeNull();
  } finally {
    localStorage.removeItem("chat_thread_sidebar_open");
  }
});
