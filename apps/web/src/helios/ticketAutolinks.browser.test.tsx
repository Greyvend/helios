import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import "../index.css";
import ChatMarkdown from "../components/ChatMarkdown";

const MESSAGE = [
  "Moved **NN-2269** and NN-2270 to review; `NN-2716` is next.",
  "",
  "| Ticket | Lane |",
  "| --- | --- |",
  "| FOX-50768 | Billing |",
  "",
  "- NN-2704 triage",
].join("\n");

it("shows ticket ids in a message as links to Linear", async () => {
  await using screen = await render(<ChatMarkdown cwd="/tmp/project" text={MESSAGE} />);
  for (const id of ["NN-2269", "NN-2270", "NN-2716", "FOX-50768", "NN-2704"]) {
    await expect
      .element(screen.getByRole("link", { name: new RegExp(id) }))
      .toHaveAttribute("href", `https://linear.app/revdotcom/issue/${id}`);
  }
  await page.screenshot({ path: "__screenshots__/ticket-links.png" });
});
