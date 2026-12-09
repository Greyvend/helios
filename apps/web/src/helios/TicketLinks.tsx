import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { useThreadShell } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { TicketCard } from "./TicketCard";
import { heliosInboxLive, type ThreadTicket, topicTicket } from "./state";

/** A thread's topic ticket as a link to Linear, with Helios's card on hover. */
export function TicketLink({ ticket }: { readonly ticket: ThreadTicket }) {
  return (
    <TicketCard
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
  );
}

/** A thread's topic ticket in its details window, picked the same way as on Threads rows. */
export function ThreadDetailsTickets({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const thread = useThreadShell(threadRef);
  const inbox = useEnvironmentQuery(
    heliosInboxLive({ environmentId: threadRef.environmentId, input: {} }),
  );
  if (thread === null) return null;
  const ticket = topicTicket(thread, inbox.data?.threadTickets?.[thread.id]);
  if (ticket === null) return null;
  return (
    <div className="flex min-w-0 items-baseline gap-2 px-3 pt-2 text-muted-foreground text-xs">
      <span className="shrink-0">{gt`Ticket`}</span>
      <TicketLink ticket={ticket} />
    </div>
  );
}
