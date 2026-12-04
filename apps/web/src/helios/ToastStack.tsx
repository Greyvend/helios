import { useGT } from "gt-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { markActivityRead } from "./activity";

const keptOnClearAll = new Set<string>();

/** Clear all leaves this toast up (the Restart toast: losing it would hide the staged build). */
export function keepOnClearAll(toastId: string) {
  keptOnClearAll.add(toastId);
}

interface StackedToast {
  readonly id: string;
  readonly transitionStatus?: "starting" | "ending" | undefined;
  readonly data?: { readonly onClose?: (() => void) | undefined } | undefined;
}

/** The live toasts when they form a stack with something Clear all can close, else null. */
export function toastStack<T extends StackedToast>(
  toasts: ReadonlyArray<T>,
): ReadonlyArray<T> | null {
  const live = toasts.filter((toast) => toast.transitionStatus !== "ending");
  return live.length >= 2 && live.some((toast) => !keptOnClearAll.has(toast.id)) ? live : null;
}

/**
 * The top card's corner: Clear all, which becomes the card's own close button once the pointer is
 * on the card. Reaching the corner straight from outside keeps Clear all, so it stays clickable.
 */
export function ToastStackCorner({
  stack,
  close,
  children,
}: {
  readonly stack: ReadonlyArray<StackedToast> | null;
  readonly close: (toastId: string) => void;
  /** The card's close button. */
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const clearAllRef = useRef<HTMLButtonElement>(null);
  const [onCard, setOnCard] = useState(false);
  const stacked = stack !== null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the pointer over the toast card, an element this component does not render
  useEffect(() => {
    const card = clearAllRef.current?.parentElement;
    if (!stacked || !card) return;
    const over = (event: PointerEvent) => {
      if (!clearAllRef.current?.contains(event.target as Node)) setOnCard(true);
    };
    const leave = () => setOnCard(false);
    card.addEventListener("pointerover", over);
    card.addEventListener("pointerleave", leave);
    return () => {
      card.removeEventListener("pointerover", over);
      card.removeEventListener("pointerleave", leave);
      setOnCard(false);
    };
  }, [stacked]);

  if (stack === null) return children;
  if (onCard) return children;

  const clearAll = () => {
    for (const toast of stack) {
      if (keptOnClearAll.has(toast.id)) continue;
      toast.data?.onClose?.();
      close(toast.id);
    }
    markActivityRead();
  };

  return (
    <button
      ref={clearAllRef}
      type="button"
      onClick={clearAll}
      aria-label={gt("Clear all {count} notifications", { count: String(stack.length) })}
      data-slot="toast-clear-all"
      className="absolute -top-1.5 -right-1.5 z-20 inline-flex h-6 cursor-pointer items-center rounded-full border border-border/60 bg-popover/92 px-2.5 text-xs font-medium text-muted-foreground shadow-sm outline-none backdrop-blur-sm transition-colors hover:bg-popover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
    >
      {gt("Clear all", { $context: "button: dismiss every notification toast" })}
    </button>
  );
}

/** Inside the top card of a stack: how many notifications it holds. */
export function ToastStackCount({ stack }: { readonly stack: ReadonlyArray<StackedToast> | null }) {
  const gt = useGT();
  if (stack === null) return null;
  return (
    <p className="-mt-1.5 px-3.5 pb-2.5 text-xs text-muted-foreground">
      {gt("{count} notifications", { count: String(stack.length) })}
    </p>
  );
}
