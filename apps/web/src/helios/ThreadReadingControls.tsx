import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

export function ThreadUnreadDivider() {
  const gt = useGT();
  return (
    <div
      role="separator"
      aria-label={gt`New messages`}
      className="flex items-center gap-2 pt-2 pb-3 text-destructive-foreground text-xs"
    >
      <span className="h-px flex-1 bg-destructive/65" />
      <span className="shrink-0 font-medium">{gt`New messages`}</span>
      <span className="h-px flex-1 bg-destructive/65" />
    </div>
  );
}

/**
 * The floating jump to the first unread message. Its glow pulses three times when it shows and
 * each time the count grows, then stays lit: a looping pulse would repaint all day.
 */
export function NewMessagesButton(props: { readonly count: number; readonly onClick: () => void }) {
  const gt = useGT();
  const count = props.count > 99 ? "99+" : String(props.count);
  return (
    <button
      type="button"
      data-scroll-to-end="true"
      onPointerDown={(event) => event.preventDefault()}
      onClick={props.onClick}
      className="helios-new-messages pointer-events-auto relative inline-flex h-7 items-center gap-1.5 rounded-full border border-primary/45 bg-popover px-3 font-medium text-primary text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span key={props.count} aria-hidden className="helios-new-messages-glow" />
      <ChevronDownIcon aria-hidden className="size-3.5" />
      {gt`New messages`}
      {props.count > 0 ? (
        <span
          key={count}
          aria-hidden
          className="helios-new-messages-count absolute -top-2 -right-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-background bg-primary px-1 font-bold text-3xs text-primary-foreground tabular-nums"
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}

export function ThreadExchangeToggle(props: {
  readonly collapsed: boolean;
  readonly request: string;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const label = props.collapsed ? gt`Expand exchange` : gt`Collapse exchange`;
  const Icon = props.collapsed ? ChevronRightIcon : ChevronDownIcon;
  const title = props.request.trim().split(/\r?\n/, 1)[0]?.slice(0, 200);
  return (
    <div className={props.collapsed ? "flex min-w-0 items-center gap-1 border-b pb-1.5" : "flex"}>
      <SharedTooltipTrigger
        label={label}
        render={
          <Button
            aria-label={label}
            aria-expanded={!props.collapsed}
            size="icon-xs"
            variant="ghost-muted"
            onClick={props.onToggle}
          />
        }
      >
        <Icon aria-hidden />
      </SharedTooltipTrigger>
      {props.collapsed ? (
        <span className="min-w-0 truncate text-muted-foreground text-sm">
          {title || gt`Collapsed exchange`}
        </span>
      ) : null}
    </div>
  );
}
