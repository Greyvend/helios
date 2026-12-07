import { useGT } from "gt-react";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { cn } from "~/lib/utils";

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
      aria-label={gt`Clear all ${{ count: String(stack.length) }} notifications`}
      data-slot="toast-clear-all"
      className="absolute -top-1.5 -right-1.5 z-20 inline-flex h-6 cursor-pointer items-center rounded-full border border-border/60 bg-popover/92 px-2.5 text-xs font-medium text-muted-foreground shadow-sm outline-none backdrop-blur-sm transition-colors hover:bg-popover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
    >
      {gt({ context: "button: dismiss every notification toast" })`Clear all`}
    </button>
  );
}

/** Inside the top card of a stack: how many notifications it holds. */
export function ToastStackCount({ stack }: { readonly stack: ReadonlyArray<StackedToast> | null }) {
  const gt = useGT();
  if (stack === null) return null;
  return (
    <p className="-mt-1.5 px-3.5 pb-2.5 text-xs text-muted-foreground">
      {gt`${{ count: String(stack.length) }} notifications`}
    </p>
  );
}

/**
 * The toast viewport (Base UI's `render`). Base UI expands a stack while the pointer is on it;
 * Helios expands it on a click and keeps it open until a click outside it, Escape outside it, or
 * the stack shrinking to one toast. Base UI's own hover handlers open it, so its timers stay
 * paused while it is open, and a lone toast keeps them: hovering it still pauses its timer.
 */
export function StackViewport({
  stacked,
  onMouseEnter,
  onMouseMove: _onMouseMove,
  onMouseLeave,
  onClick,
  ref,
  className,
  ...props
}: ComponentProps<"div"> & { readonly stacked: boolean }) {
  const [open, setOpen] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const hovered = useRef(false);
  if (!stacked && open) setOpen(false);
  const expanded = stacked && open;

  // Base UI's hover handlers read no event.
  const setHovered = (on: boolean) => {
    if (hovered.current === on) return;
    hovered.current = on;
    (on ? onMouseEnter : onMouseLeave)?.(undefined as never);
  };
  const syncHovered = useEffectEvent(setHovered);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Base UI's toast store holds the expanded state; this sets it from the click state
  useEffect(() => {
    syncHovered(stacked && open);
  }, [stacked, open]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the open stack on a pointer press outside it or Escape, events outside this element
  useEffect(() => {
    if (!expanded) return;
    const pressed = (event: PointerEvent) => {
      if (!viewportRef.current?.contains(event.target as Node)) setOpen(false);
    };
    // Escape in a focused toast stays Base UI's: it closes that toast.
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !viewportRef.current?.contains(document.activeElement)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", pressed, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", pressed, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [expanded]);

  const hover = stacked ? undefined : (on: boolean) => () => setHovered(on);
  return (
    <div
      {...props}
      ref={(node) => {
        viewportRef.current = node;
        if (typeof ref === "function") return ref(node);
        if (ref) ref.current = node;
      }}
      className={cn(className, stacked && !open && "cursor-pointer")}
      onMouseEnter={hover?.(true)}
      onMouseMove={hover?.(true)}
      onMouseLeave={hover?.(false)}
      onClick={(event) => {
        onClick?.(event);
        const target = event.target as Element;
        if (stacked && !open && !target.closest("button, a, input, textarea, select")) {
          setOpen(true);
        }
      }}
    />
  );
}
