import { useEffect, useEffectEvent, type MouseEvent } from "react";

// Where a double-click renames, a single click waits this long before it acts.
const DOUBLE_CLICK_MS = 250;
let pendingClick: ReturnType<typeof setTimeout> | undefined;

/** Runs a single click's action once no second click follows; a keyboard click acts at once. */
export function afterDoubleClickWindow(detail: number, action: () => void) {
  clearTimeout(pendingClick);
  if (detail === 0) action();
  else pendingClick = setTimeout(action, DOUBLE_CLICK_MS);
}

/** A double-click cancels the single click it started with. */
export function cancelPendingClick() {
  clearTimeout(pendingClick);
}

/**
 * The thread title's menu. On desktop it is native and takes the next click, so a click on the
 * title waits out a double-click first; the chevron, a keyboard click and the web menu open at once.
 */
export function openTitleMenu(event: MouseEvent, open: () => void) {
  const onChevron =
    event.target instanceof Element && event.target.closest("[data-thread-title-chevron]") !== null;
  if (onChevron || window.desktopBridge === undefined) open();
  else afterDoubleClickWindow(event.detail, open);
}

/** F2 renames the open thread, as it renames a row on Threads. */
export function useF2Rename(onRename: (() => void) | null) {
  const rename = useEffectEvent(() => onRename?.());
  const enabled = onRename !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- F2 is read from the window, wherever focus is.
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "F2" || event.repeat || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      rename();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
