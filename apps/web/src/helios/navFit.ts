import { useState } from "react";

import { observeResize } from "~/lib/observeResize";

const PARTS = "[data-helios-nav-left], [data-helios-nav-tabs], [data-helios-nav-right]";

/**
 * The width an element's visible contents span, plus its padding on the given side. Boxes, not a
 * Range: the panel toggles sit in `display: contents` slots, which a Range leaves out.
 */
function contentWidth(element: Element, paddingSide: "left" | "right"): number {
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  for (const child of element.querySelectorAll("*")) {
    if (child.closest("[inert]")) continue;
    const box = child.getBoundingClientRect();
    if (box.width === 0) continue;
    left = Math.min(left, box.left);
    right = Math.max(right, box.right);
  }
  const padding = Number.parseFloat(
    getComputedStyle(element).getPropertyValue(`padding-${paddingSide}`),
  );
  return Math.max(0, right - left) + (Number.isFinite(padding) ? padding : 0);
}

/**
 * Whether the top bar shows its tabs as icons: on when the named tabs, the brand and the buttons
 * on the right no longer fit on one line. The named width is remembered while the names are
 * hidden, so the bar switches back once they fit again.
 */
export function useCompactNav() {
  const [compact, setCompact] = useState(false);
  const [headerRef] = useState(() => {
    let current = false;
    let namedNavWidth = 0;
    const measure = (header: HTMLElement) => {
      const left = header.querySelector("[data-helios-nav-left]");
      const nav = header.querySelector("[data-helios-nav-tabs]");
      const right = header.querySelector("[data-helios-nav-right]");
      if (!left || !nav || !right) return;
      if (!current) namedNavWidth = contentWidth(nav, "left");
      const gap = Number.parseFloat(getComputedStyle(header).columnGap) || 0;
      const needed =
        contentWidth(left, "left") + namedNavWidth + contentWidth(right, "right") + gap * 2;
      // Slack while compact keeps a width right at the edge from flipping on every resize.
      const next = needed > header.clientWidth - (current ? 8 : 0);
      if (next === current) return;
      current = next;
      setCompact(next);
    };
    return (header: HTMLElement) =>
      observeResize([header, ...header.querySelectorAll(PARTS)], () => measure(header));
  });
  return { compact, headerRef };
}
