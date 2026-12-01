import { cn } from "../lib/utils";
import markUrl from "../../../../assets/helios/helios-mark-64.png";

export function HeliosBrandMark({ onBackdrop }: { onBackdrop: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold tracking-tight">
      <img src={markUrl} alt="" className="size-5 shrink-0 rounded-md" />
      <span className={cn("truncate", onBackdrop ? "text-white" : "text-foreground")}>
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"Helios"}
      </span>
    </span>
  );
}
