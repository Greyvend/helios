import { type ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

type TitlebarSlot = "thread-panel" | "controls";

const slots = new Map<TitlebarSlot, Element>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const setSlot = (slot: TitlebarSlot, element: Element | null) => {
  if (element === null) slots.delete(slot);
  else slots.set(slot, element);
  for (const listener of listeners) listener();
};

const slotRef = (slot: TitlebarSlot) => (element: HTMLDivElement) => {
  setSlot(slot, element);
  return () => setSlot(slot, null);
};
const threadPanelRef = slotRef("thread-panel");
const controlsRef = slotRef("controls");

/** The end of the Helios top bar, where the thread's panel toggles render. */
export function TitlebarSlots() {
  return (
    <>
      <div data-helios-titlebar-slot="thread-panel" ref={threadPanelRef} />
      <div data-helios-titlebar-slot="controls" ref={controlsRef} />
    </>
  );
}

/**
 * Renders the thread's panel toggles (details, terminal, right panel) in the Helios top bar
 * instead of a row of their own under it; without the top bar they stay where T3 Code puts them.
 */
export function useTitlebarPortal(slot: TitlebarSlot, controls: ReactNode) {
  const target = useSyncExternalStore(
    subscribe,
    () => slots.get(slot) ?? null,
    () => null,
  );
  return target === null ? controls : createPortal(controls, target);
}
