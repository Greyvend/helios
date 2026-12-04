import { describe, expect, it } from "@effect/vitest";

import {
  heliosTicketLinkKey,
  linearIssueUrl,
  ticketIds,
  withoutTicketIds,
} from "./heliosTickets.ts";

describe("ticketIds", () => {
  it("finds ids from every team, in order, once each", () => {
    expect(
      ticketIds("NN-2704 then AI-592, FOX-50480 and CAT-309 (DEVOPS-3016); NN-2704 again"),
    ).toEqual(["NN-2704", "AI-592", "FOX-50480", "CAT-309", "DEVOPS-3016"]);
    expect(ticketIds("REVAI-5661 and REV-453")).toEqual(["REVAI-5661", "REV-453"]);
  });

  it("reads Linear URLs, in their place among bare ids", () => {
    expect(
      ticketIds("see AI-1 and https://linear.app/revdotcom/issue/nn-2246/move-nlp-off-azure"),
    ).toEqual(["AI-1", "NN-2246"]);
  });

  it("ignores standards, versions and lower-case prose", () => {
    expect(
      ticketIds("UTF-8, SHA-256, GPT-4, ISO-8601, CVE-2024-1234, e-2 and v1-2 are not tickets"),
    ).toEqual([]);
  });

  it("reads lower-case branch names only when asked", () => {
    expect(ticketIds("feature/nn-2704")).toEqual([]);
    expect(ticketIds("feature/nn-2704", { anyCase: true })).toEqual(["NN-2704"]);
  });

  it("builds the issue URL", () => {
    expect(linearIssueUrl("NN-2704")).toBe("https://linear.app/revdotcom/issue/NN-2704");
  });
});

describe("withoutTicketIds", () => {
  it("drops ids and the separators around them", () => {
    expect(withoutTicketIds("NN-2704: large-chat case header")).toBe("Large-chat case header");
    expect(
      withoutTicketIds("AI-388 + AI-389 (AI-257): re-encode decode-unstable media (Phase 1)"),
    ).toBe("Re-encode decode-unstable media (Phase 1)");
    expect(withoutTicketIds("[AI-592] Clear no-audio error")).toBe("Clear no-audio error");
    expect(withoutTicketIds("Deprecation audit (NN-2458)")).toBe("Deprecation audit");
    expect(withoutTicketIds("Bump sharp - FOX-50972")).toBe("Bump sharp");
  });

  it("keeps an id inside the sentence", () => {
    expect(withoutTicketIds("NN-2235: check folders after FOX-50598 shipped")).toBe(
      "Check folders after FOX-50598 shipped",
    );
    expect(withoutTicketIds("NN-1390: Rebuild definitions (NN-1050 follow-ups)")).toBe(
      "Rebuild definitions (NN-1050 follow-ups)",
    );
  });

  it("keeps a title that has no id, or that is only an id", () => {
    expect(withoutTicketIds("Grafana Slack alerts")).toBe("Grafana Slack alerts");
    expect(withoutTicketIds("NN-2704")).toBe("NN-2704");
  });
});

describe("heliosTicketLinkKey", () => {
  it("reads the ticket from a helios://ticket link and refuses anything else", () => {
    expect(heliosTicketLinkKey("helios://ticket/NN-1234")).toBe("NN-1234");
    expect(heliosTicketLinkKey("helios://ticket/nn-1234/")).toBe("NN-1234");
    expect(heliosTicketLinkKey("HELIOS://Ticket/ai-7")).toBe("AI-7");
    expect(heliosTicketLinkKey("helios://ticket/NN-1234/extra")).toBeNull();
    expect(heliosTicketLinkKey("helios://ticket/")).toBeNull();
    expect(heliosTicketLinkKey("helios://thread/NN-1234")).toBeNull();
    expect(heliosTicketLinkKey("t3code://ticket/NN-1234")).toBeNull();
    expect(heliosTicketLinkKey("https://linear.app/x/issue/NN-1234")).toBeNull();
    expect(heliosTicketLinkKey("not a url")).toBeNull();
  });
});
