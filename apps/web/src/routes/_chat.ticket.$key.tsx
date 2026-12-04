import { createFileRoute } from "@tanstack/react-router";

import { TicketPage } from "../helios/TicketPage";

export const Route = createFileRoute("/_chat/ticket/$key")({
  validateSearch: (raw: Record<string, unknown>): { readonly all?: true } =>
    raw.all === true || raw.all === "true" ? { all: true } : {},
  component: function TicketRoute() {
    const { key } = Route.useParams();
    const { all } = Route.useSearch();
    return <TicketPage key={key} ticketKey={key} showAll={all === true} />;
  },
});
