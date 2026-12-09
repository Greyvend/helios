import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import { topicTicket } from "./state";
import { startTicketThreadBrief, ticketThreads, ticketThreadState } from "./ticketThreads";

const thread = (id: string, fields: Record<string, unknown> = {}) =>
  ({
    id,
    title: "Untitled",
    branch: null,
    issues: [],
    archivedAt: null,
    deletedAt: null,
    settledAt: null,
    settledOverride: null,
    source: { tags: [] },
    lineage: { relationshipToParent: null },
    updatedAt: "2026-12-03T10:00:00.000Z",
    ...fields,
  }) as unknown as EnvironmentThreadShell;

const ids = (threads: ReadonlyArray<EnvironmentThreadShell>) => threads.map((t) => t.id);

describe("ticketThreads", () => {
  it("finds live, settled and archived threads for a ticket, newest first", () => {
    const found = ticketThreads(
      "NN-12",
      [
        thread("title", { title: "NN-12: fix the alert", updatedAt: "2026-12-01T00:00:00.000Z" }),
        thread("branch", {
          branch: "feature/nn-12",
          settledAt: "2026-12-02T00:00:00.000Z",
          updatedAt: "2026-12-02T00:00:00.000Z",
        }),
        thread("archived", {
          title: "Review NN-12",
          archivedAt: "2026-12-04T00:00:00.000Z",
          updatedAt: "2026-12-04T00:00:00.000Z",
        }),
        thread("first-message"),
        thread("other", { title: "NN-120: something else" }),
        thread("lower", { title: "PR nn-12 review", updatedAt: "2026-11-30T00:00:00.000Z" }),
      ],
      { "first-message": ["NN-12"] },
    );
    expect(ids(found)).toEqual(["archived", "first-message", "branch", "title", "lower"]);
    expect(found.map(ticketThreadState)).toEqual([
      "archived",
      "active",
      "settled",
      "active",
      "active",
    ]);
  });

  it("leaves out side chats, subagents, scheduled jobs, the orchestrator and deleted threads", () => {
    const named = { title: "NN-12 work" };
    const found = ticketThreads(
      "NN-12",
      [
        thread("side", { ...named, lineage: { sideChat: true } }),
        thread("subagent", { ...named, lineage: { relationshipToParent: "subagent" } }),
        thread("job", { ...named, source: { tags: ["helios:system"] } }),
        thread("home", { ...named, source: { tags: ["helios:orchestrator"] } }),
        thread("deleted", { ...named, deletedAt: "2026-12-04T00:00:00.000Z" }),
        thread("work", named),
        thread("work", named),
      ],
      {},
    );
    expect(ids(found)).toEqual(["work"]);
  });

  it("asks for nothing to be posted without Serge's words", () => {
    expect(startTicketThreadBrief("NN-12")).toContain("linear.app/revdotcom/issue/NN-12");
    expect(startTicketThreadBrief("NN-12")).toContain("without my words");
  });
});

describe("topicTicket", () => {
  const link = (key: string, source: string, linkedAt: string) => ({
    tracker: "linear",
    displayKey: key,
    url: `https://linear.app/issue/${key}`,
    source,
    linkedAt,
  });
  const agentLinks = [
    link("NN-9", "agent", "2026-12-02T00:00:00.000Z"),
    link("NN-7", "agent", "2026-12-01T00:00:00.000Z"),
  ];

  it("picks one ticket: Serge's link, the branch, the title, the brief, then the first agent link", () => {
    const pick = (fields: Record<string, unknown>, firstMessage?: ReadonlyArray<string>) =>
      topicTicket(thread("t", fields), firstMessage)?.id ?? null;
    expect(
      pick({
        branch: "feature/nn-1",
        issues: [...agentLinks, link("NN-5", "manual", "2026-12-03T00:00:00.000Z")],
      }),
    ).toBe("NN-5");
    expect(pick({ branch: "feature/nn-1", title: "NN-2 fix", issues: agentLinks })).toBe("NN-1");
    expect(pick({ title: "NN-2 fix", issues: agentLinks }, ["NN-3", "NN-4"])).toBe("NN-2");
    expect(pick({ issues: agentLinks }, ["NN-3", "NN-4"])).toBe("NN-3");
    expect(pick({ issues: agentLinks })).toBe("NN-7");
    expect(pick({})).toBeNull();
  });
});
