import { toHtml } from "hast-util-to-html";
import { expect, it } from "vite-plus/test";

import { wordsHast } from "../markdown/wordsHast";

const html = (markdown: string, extensions = {}) =>
  toHtml(
    wordsHast(markdown, {
      math: false,
      breaks: false,
      escapeHtml: false,
      insights: false,
      extensions,
    }),
  );
const link = (id: string) => `<a href="https://linear.app/revdotcom/issue/${id}">`;

it.each([
  ["plain text", "Shipped NN-2269 today.", `Shipped ${link("NN-2269")}NN-2269</a> today.`],
  ["bold", "**FOX-50768** is next", `<strong>${link("FOX-50768")}FOX-50768</a></strong>`],
  ["a table cell", "| Ticket |\n| --- |\n| AI-468 |", `<td>${link("AI-468")}AI-468</a></td>`],
  [
    "inline code",
    "See `EXTRA-67`.",
    `${link("EXTRA-67")}<code data-inline-code="" dir="ltr">EXTRA-67</code></a>`,
  ],
  ["a list item", "- NN-2704 triage", `<li>${link("NN-2704")}NN-2704</a> triage</li>`],
])("links a ticket id in %s to Linear", (_where, markdown, expected) => {
  expect(html(markdown)).toContain(expected);
});

it.each([
  ["a code block", "```\nNN-2269\n```"],
  ["a command in inline code", "`git checkout feature/NN-2269`"],
  ["an existing link", "[the ticket NN-2269](https://example.com)"],
  ["lower case", "nn-2269"],
  ["a standard's name", "UTF-8 and SHA-256"],
])("leaves %s alone", (_where, markdown) => {
  expect(html(markdown)).not.toContain("linear.app");
});

it("leaves inert Markdown without links", () => {
  expect(html("NN-2269", { inert: true })).not.toContain("<a");
});
