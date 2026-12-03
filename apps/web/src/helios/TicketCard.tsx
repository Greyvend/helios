import type { HeliosTicket, HeliosTicketResult } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { CalendarIcon, UserIcon } from "lucide-react";
import { cloneElement, useState, type ComponentPropsWithoutRef, type ReactElement } from "react";

import { RelativeTime } from "~/components/RelativeTime";
import { Button } from "~/components/ui/button";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "~/components/ui/preview-card";
import { cn } from "~/lib/utils";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";
import { heliosTicketGet } from "./state";

const LINEAR_ISSUE =
  /^https:\/\/linear\.app\/[^/]+\/issue\/([A-Z][A-Z0-9]{1,9}-\d{1,6})(?:[/?#]|$)/;

/** The ticket id a Linear issue link points at, or null for any other link. */
export function linearTicketId(href: string | undefined): string | null {
  return href === undefined ? null : (LINEAR_ISSUE.exec(href)?.[1] ?? null);
}

// For this session. A failure or a missing key is asked again on the next hover.
const answers = new Map<string, HeliosTicketResult>();
const pending = new Map<string, Promise<HeliosTicketResult>>();

/**
 * A Linear ticket link with a hover card: its title, status, assignee and last update, read with
 * the Linear key saved under Settings → Source control → Issue trackers. A click still opens Linear.
 */
export function TicketCard({
  id,
  link,
}: {
  readonly id: string;
  readonly link: ReactElement<ComponentPropsWithoutRef<"a">>;
}) {
  const environmentId = usePrimaryEnvironmentId();
  const getTicket = useAtomCommand(heliosTicketGet, { reportFailure: false });
  const [answer, setAnswer] = useState<HeliosTicketResult | null>(() => answers.get(id) ?? null);

  const load = () => {
    const cached = answers.get(id);
    if (cached !== undefined) return setAnswer(cached);
    if (environmentId === null) return;
    let request = pending.get(id);
    if (request === undefined) {
      request = getTicket({ environmentId, input: { id } }).then((result): HeliosTicketResult =>
        result._tag === "Success"
          ? result.value
          : { status: "failed", reason: "Helios couldn't ask Linear." },
      );
      pending.set(id, request);
      void request.then((value) => {
        pending.delete(id);
        if (value.status === "found" || value.status === "not-found") answers.set(id, value);
      });
    }
    void request.then(setAnswer);
  };

  return (
    <PreviewCard
      onOpenChange={(open) => {
        if (open) load();
      }}
    >
      <PreviewCardTrigger
        delay={350}
        closeDelay={120}
        // No dotted hover underline; keyboard focus keeps a plain one.
        render={cloneElement(link, {
          className: cn(link.props.className, "bg-none! focus-visible:underline"),
        })}
      />
      <PreviewCardPopup align="start" className="w-80 max-w-[calc(100vw-2rem)]">
        <div className="p-3">
          <TicketCardBody id={id} answer={answer} />
        </div>
      </PreviewCardPopup>
    </PreviewCard>
  );
}

function TicketCardBody({
  id,
  answer,
}: {
  readonly id: string;
  readonly answer: HeliosTicketResult | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  if (answer === null) {
    return <p className="text-muted-foreground text-xs">{gt("Loading {id}…", { id })}</p>;
  }
  switch (answer.status) {
    case "found":
      return <TicketDetails ticket={answer.ticket} />;
    case "not-connected":
      return (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm">{gt("Connect Linear to see this ticket")}</p>
          <p className="text-muted-foreground text-xs">
            {gt("Add a Linear API key under Issue trackers. Helios only reads tickets with it.")}
          </p>
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              void navigate({ to: "/settings/source-control", hash: "issue-trackers" })
            }
          >
            {gt("Open Issue trackers")}
          </Button>
        </div>
      );
    case "not-found":
      return (
        <div className="flex flex-col gap-1">
          <p className="text-sm">{gt("Couldn't load this ticket")}</p>
          <p className="text-muted-foreground text-xs">
            {gt("Linear has no {id}, or the saved key can't see it.", { id })}
          </p>
        </div>
      );
    case "failed":
      return (
        <div className="flex flex-col gap-1">
          <p className="text-sm">{gt("Couldn't load this ticket")}</p>
          <p className="text-muted-foreground text-xs">{answer.reason}</p>
        </div>
      );
  }
}

function TicketDetails({ ticket }: { readonly ticket: HeliosTicket }) {
  const gt = useGT();
  const updated = <RelativeTime timestamp={ticket.updatedAt} />;
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
        <span className="shrink-0 tabular-nums">{ticket.id}</span>
        {ticket.team === null ? null : (
          <>
            <span aria-hidden>·</span>
            <span className="min-w-0 truncate">{ticket.team}</span>
          </>
        )}
        {ticket.state === null ? null : (
          <span className="ms-auto inline-flex shrink-0 items-center gap-1 text-foreground">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ backgroundColor: ticket.state.color }}
            />
            {ticket.state.name}
          </span>
        )}
      </div>
      <p className="mt-1 line-clamp-3 text-sm font-medium leading-snug text-foreground text-pretty">
        {ticket.title}
      </p>
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
        <span className="inline-flex min-w-0 items-center gap-1">
          <UserIcon aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{ticket.assignee ?? gt("Unassigned")}</span>
        </span>
        <span aria-hidden>·</span>
        <span className="shrink-0">
          <T>
            updated <Var>{updated}</Var>
          </T>
        </span>
        {ticket.dueDate === null ? null : (
          <>
            <span aria-hidden>·</span>
            <span className="inline-flex shrink-0 items-center gap-1">
              <CalendarIcon aria-hidden className="size-3" />
              {gt("due {date}", { date: formatDue(ticket.dueDate) })}
            </span>
          </>
        )}
      </div>
      {ticket.project === null ? null : (
        <p className="mt-1 truncate text-xs text-muted-foreground">{ticket.project}</p>
      )}
    </div>
  );
}

// Linear's due date is a calendar day with no time zone.
const formatDue = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
