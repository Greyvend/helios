import { linearIssueUrl, ticketIdMatches } from "@t3tools/contracts";
import type { Element, ElementContent } from "hast";

const ticketLink = (id: string, children: ElementContent[]): Element => ({
  type: "element",
  tagName: "a",
  properties: { href: linearIssueUrl(id) },
  children,
});

/** Ticket ids in chat text (`ABC-12`) as links to Linear, which then preview like any Linear link. */
export function linkTickets(parts: ElementContent[]): ElementContent[] {
  return parts.flatMap((part) => {
    if (part.type !== "text") return [part];
    const found = ticketIdMatches(part.value);
    if (found.length === 0) return [part];
    const linked: ElementContent[] = [];
    let start = 0;
    for (const { index, id } of found) {
      if (start < index) linked.push({ type: "text", value: part.value.slice(start, index) });
      linked.push(ticketLink(id, [{ type: "text", value: id }]));
      start = index + id.length;
    }
    if (start < part.value.length) linked.push({ type: "text", value: part.value.slice(start) });
    return linked;
  });
}

/** Inline code holding only a ticket id links too; code with more in it is a command, left alone. */
export function linkTicketCode(code: Element): Element {
  const [only] = code.children;
  if (code.children.length !== 1 || only?.type !== "text") return code;
  const id = only.value.trim();
  return ticketIdMatches(id)[0]?.id === id ? ticketLink(id, [code]) : code;
}

/** A cheap pre-check, so the Linear connection is read only for text that names a ticket. */
export const mayContainTicket = (text: string) => ticketIdMatches(text).length > 0;
