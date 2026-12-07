import { expect, it } from "vite-plus/test";

import { render } from "../../test/render";
import "../index.css";
import { WorkspaceTitlebarControls } from "~/components/chat/PanelLayoutControls";
import { PanelTabsSlot, TitlebarSlots } from "./titlebarSlots";

it("puts the panel toggles in the top bar and maximize at the end of the panel's tab row", async () => {
  await using screen = await render(
    <>
      <header data-testid="top-bar">
        <TitlebarSlots />
      </header>
      <div data-testid="panel-tabs">
        <PanelTabsSlot />
      </div>
      <WorkspaceTitlebarControls
        showMaximizeControl
        rightPanelOpen
        animationsActive={false}
        maximized={false}
        onToggleMaximized={() => {}}
        maximizeShortcutLabel={null}
      >
        <button type="button">Toggle right panel</button>
      </WorkspaceTitlebarControls>
    </>,
  );
  const maximize = screen.getByRole("button", { name: "Maximize panel" });
  await expect.element(maximize).toBeVisible();
  expect(maximize.element().closest('[data-testid="panel-tabs"]')).not.toBeNull();
  const toggle = screen.getByRole("button", { name: "Toggle right panel" });
  expect(toggle.element().closest('[data-testid="top-bar"]')).not.toBeNull();
});
