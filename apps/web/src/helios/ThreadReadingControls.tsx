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
