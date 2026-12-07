import { expect, it } from "vite-plus/test";

import { render } from "../../test/render";
import "../index.css";
import { useCompactNav } from "./navFit";

function Bar({ width }: { readonly width: number }) {
  const { compact, headerRef } = useCompactNav();
  return (
    <header
      ref={headerRef}
      data-testid="bar"
      data-compact={compact ? "" : undefined}
      style={{ width, display: "grid", columnGap: 8 }}
      className="grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)]"
    >
      <div data-helios-nav-left>
        <span className="inline-block w-20" />
      </div>
      <nav data-helios-nav-tabs className="flex">
        <span className={compact ? "inline-block w-24" : "inline-block w-80"} />
      </nav>
      <div data-helios-nav-right className="flex justify-end">
        <span className="inline-block w-32" />
      </div>
    </header>
  );
}

it("shows the tabs as icons only while the named tabs do not fit on one line", async () => {
  // Named: 80 + 320 + 128 + 2 gaps of 8 = 544px.
  await using screen = await render(<Bar width={700} />);
  const bar = () => screen.container.querySelector("[data-testid=bar]")!;
  await expect.poll(() => bar().hasAttribute("data-compact")).toBe(false);

  await screen.rerender(<Bar width={500} />);
  await expect.poll(() => bar().hasAttribute("data-compact")).toBe(true);

  // Just past the named width stays compact (slack against flipping), then names come back.
  await screen.rerender(<Bar width={548} />);
  await expect.poll(() => bar().hasAttribute("data-compact")).toBe(true);
  await screen.rerender(<Bar width={560} />);
  await expect.poll(() => bar().hasAttribute("data-compact")).toBe(false);
});
