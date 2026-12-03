import { linearIssueUrl, ticketIdMatches } from "@t3tools/contracts";
import type { Element, ElementContent } from "hast";

const ticketLink = (id: string, children: ElementContent[]): Element => ({
  type: "element",
  tagName: "a",
  properties: { href: linearIssueUrl(id) },
  children,
});

interface TextLink {
  readonly index: number;
  readonly text: string;
  readonly href: string;
}

/** Splits text parts around what `find` returns, each found span becoming a link. */
export function linkMatches(
  parts: ElementContent[],
  find: (text: string) => ReadonlyArray<TextLink>,
): ElementContent[] {
  return parts.flatMap((part) => {
    if (part.type !== "text") return [part];
    const found = find(part.value);
    if (found.length === 0) return [part];
    const linked: ElementContent[] = [];
    let start = 0;
    for (const { index, text, href } of found) {
      if (start < index) linked.push({ type: "text", value: part.value.slice(start, index) });
      linked.push({
        type: "element",
        tagName: "a",
        properties: { href },
        children: [{ type: "text", value: text }],
      });
      start = index + text.length;
    }
    if (start < part.value.length) linked.push({ type: "text", value: part.value.slice(start) });
    return linked;
  });
}

/** Ticket ids in chat text (`ABC-12`) as links to Linear, which then preview like any Linear link. */
export const linkTickets = (parts: ElementContent[]) =>
  linkMatches(parts, (text) =>
    ticketIdMatches(text).map(({ index, id }) => ({ index, text: id, href: linearIssueUrl(id) })),
  );

/** Inline code holding only a ticket id links too; code with more in it is a command, left alone. */
export function linkTicketCode(code: Element): Element {
  const [only] = code.children;
  if (code.children.length !== 1 || only?.type !== "text") return code;
  const id = only.value.trim();
  return ticketIdMatches(id)[0]?.id === id ? ticketLink(id, [code]) : code;
}
