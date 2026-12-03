import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useThreadShell } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { TicketCard } from "./TicketCard";
import { heliosInboxLive, type ThreadTicket, threadTickets } from "./state";

/** The first ticket as a link to Linear and the rest behind a "+n" chip, or every one as a link. */
export function TicketLinks(props: {
  readonly tickets: ReadonlyArray<ThreadTicket>;
  readonly all?: boolean;
}) {
  const [first, ...rest] = props.tickets;
  if (first === undefined) return null;
  const linked = props.all === true ? props.tickets : [first];
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      {linked.map((ticket) => (
        <TicketCard
          key={ticket.id}
          id={ticket.id}
          link={
            <a
              href={ticket.url}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 tabular-nums hover:text-foreground hover:underline"
            >
              {ticket.id}
            </a>
          }
        />
      ))}
      {props.all === true || rest.length === 0 ? null : (
        <SharedTooltipTrigger
          label={rest.map((ticket) => ticket.id).join(", ")}
          render={<span data-row-control className="cursor-default rounded bg-muted px-1" />}
        >
          +{rest.length}
        </SharedTooltipTrigger>
      )}
    </span>
  );
}

/** A thread's Linear tickets in its details window, found the same way as on Threads rows. */
export function ThreadDetailsTickets({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const thread = useThreadShell(threadRef);
  const inbox = useEnvironmentQuery(
    heliosInboxLive({ environmentId: threadRef.environmentId, input: {} }),
  );
  if (thread === null) return null;
  const tickets = threadTickets(thread, inbox.data?.threadTickets?.[thread.id]);
  if (tickets.length === 0) return null;
  return (
    <div className="flex min-w-0 items-baseline gap-2 px-3 pt-2 text-muted-foreground text-xs">
      <span className="shrink-0">{tickets.length === 1 ? gt("Ticket") : gt("Tickets")}</span>
      <TicketLinks tickets={tickets} all />
    </div>
  );
}
