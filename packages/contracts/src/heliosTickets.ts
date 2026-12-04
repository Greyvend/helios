// Linear tickets named in thread titles, messages and branches. Pure helpers, shared by the
// server (titles, first messages) and the web (Threads rows).

const LINEAR_URL = /linear\.app\/[\w-]+\/issue\/([a-z][a-z0-9]{0,9}-\d{1,6})/gi;
const TICKET_ID = /(?<![\w.-])([a-z][a-z0-9]{1,9})-(\d{1,6})(?![\w-])/gi;
// Prefixes that look like ticket keys but name standards, versions and models.
const NOT_TICKETS = new Set([
  "AES",
  "CVE",
  "COVID",
  "ES",
  "GPT",
  "HTTP",
  "ISO",
  "MD",
  "PEP",
  "RFC",
  "RSA",
  "SHA",
  "SSL",
  "TLS",
  "UTF",
  "WCAG",
]);
const isTicketPrefix = (prefix: string) => /^[A-Z]{2}/.test(prefix) && !NOT_TICKETS.has(prefix);

/**
 * Ticket ids in `text`, in order of appearance, without repeats. Linear URLs count too. Prose
 * needs capitals (`NN-12`); `anyCase` also takes branch names like `feature/nn-12`.
 */
export function ticketIds(
  text: string | null | undefined,
  options: { readonly anyCase?: boolean } = {},
): ReadonlyArray<string> {
  if (!text) return [];
  const found: Array<{ readonly at: number; readonly id: string }> = [];
  for (const match of text.matchAll(LINEAR_URL)) {
    found.push({ at: match.index, id: match[1]!.toUpperCase() });
  }
  for (const match of text
    .replace(LINEAR_URL, (url) => " ".repeat(url.length))
    .matchAll(TICKET_ID)) {
    if (options.anyCase !== true && match[1] !== match[1]!.toUpperCase()) continue;
    const prefix = match[1]!.toUpperCase();
    if (!isTicketPrefix(prefix)) continue;
    found.push({ at: match.index, id: `${prefix}-${match[2]}` });
  }
  return [...new Set([...found].sort((a, b) => a.at - b.at).map((entry) => entry.id))];
}

/** Ticket ids written in prose (`ABC-12`, capitals only), with where each starts, to link them. */
export function ticketIdMatches(
  text: string,
): ReadonlyArray<{ readonly index: number; readonly id: string }> {
  const found: Array<{ readonly index: number; readonly id: string }> = [];
  for (const match of text.matchAll(TICKET_ID)) {
    if (match[1] === match[1]!.toUpperCase() && isTicketPrefix(match[1]!)) {
      found.push({ index: match.index, id: match[0] });
    }
  }
  return found;
}

export const linearIssueUrl = (id: string) => `https://linear.app/revdotcom/issue/${id}`;

const LEADING_ID = /^\s*[[(]?([A-Za-z][A-Za-z0-9]{1,9}-\d{1,6})[\])]?\s*(?:[+,&/]|and\b)?\s*/;
const TRAILING_ID = /\s*(?:[+,&/]|and\b)?\s*[[(]?([A-Za-z][A-Za-z0-9]{1,9}-\d{1,6})[\])]?\s*$/;
const EDGE_SEPARATORS = /^[\s:|\u2013\u2014,-]+|[\s:|\u2013\u2014,-]+$/g;

/**
 * A generated title without the ticket ids that open or close it, with their brackets and
 * separators. An id inside the sentence stays, since dropping it would break the sentence.
 */
export function withoutTicketIds(title: string): string {
  let next = title;
  const strip = (pattern: RegExp) => {
    for (let match = next.match(pattern); match !== null; match = next.match(pattern)) {
      if (ticketIds(match[1]!.toUpperCase()).length === 0) return;
      next = next.slice(0, match.index) + next.slice(match.index! + match[0].length);
    }
  };
  strip(LEADING_ID);
  const leading = next !== title;
  strip(TRAILING_ID);
  next = next.replace(EDGE_SEPARATORS, "").trim();
  if (next === "") return title.trim();
  return leading ? next.charAt(0).toUpperCase() + next.slice(1) : next;
}

/** The URL scheme the packaged Helios app owns, apart from T3 Code's `t3code`. */
export const HELIOS_URL_SCHEME = "helios";
const TICKET_LINK = /^\/*([A-Za-z][A-Za-z0-9]{1,9}-\d{1,6})\/?$/;

/**
 * The ticket a `helios://ticket/NN-12` link opens, upper-cased, or null for any other link.
 * The key must look like a ticket id; anything else in the path is refused.
 */
export function heliosTicketLinkKey(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== `${HELIOS_URL_SCHEME}:` || url.host.toLowerCase() !== "ticket") return null;
  const key = TICKET_LINK.exec(url.pathname)?.[1];
  return key === undefined ? null : key.toUpperCase();
}
