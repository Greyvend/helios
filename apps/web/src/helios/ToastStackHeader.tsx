import { useGT } from "gt-react";

import { Button } from "~/components/ui/button";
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

/** Above a stack of two or more toasts: how many there are and Clear all. */
export function ToastStackHeader({
  toasts,
  close,
  isTop,
}: {
  readonly toasts: ReadonlyArray<StackedToast>;
  readonly close: (toastId: string) => void;
  readonly isTop: boolean;
}) {
  const gt = useGT();
  const live = toasts.filter((toast) => toast.transitionStatus !== "ending");
  const clearable = live.filter((toast) => !keptOnClearAll.has(toast.id));
  if (live.length < 2 || clearable.length === 0) return null;

  const clearAll = () => {
    for (const toast of clearable) {
      toast.data?.onClose?.();
      close(toast.id);
    }
    markActivityRead();
  };

  return (
    <div
      className={
        isTop
          ? "pointer-events-auto absolute right-0 bottom-full mb-1.5 flex items-center gap-2"
          : "pointer-events-auto absolute top-full right-0 mt-1.5 flex items-center gap-2"
      }
      data-slot="toast-stack-header"
    >
      <span className="text-xs text-muted-foreground">
        {gt("{count} notifications", { count: String(live.length) })}
      </span>
      <Button size="xs" variant="outline" onClick={clearAll}>
        {gt("Clear all", { $context: "button: dismiss every notification toast" })}
      </Button>
    </div>
  );
}
