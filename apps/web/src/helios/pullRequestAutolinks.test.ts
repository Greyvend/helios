import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  linkPullRequests,
  pullRequestReferences,
  threadPullRequestHref,
} from "./pullRequestAutolinks";

const project = (owner: string, name: string) =>
  ({ repositoryIdentity: { provider: "github", owner, name } }) as unknown as EnvironmentProject;
const projects = [project("revdotcom", "revil-nexus"), project("revdotcom", "revaiapi")];
const hrefs = (text: string) => pullRequestReferences(text, projects).map((link) => link.href);

describe("pullRequestReferences", () => {
  it("links a fully named PR, and a known repository's PR in the ways Serge's threads write it", () => {
    expect(hrefs("see revdotcom/revil-nexus#1469")).toEqual([
      "https://github.com/revdotcom/revil-nexus/pull/1469",
    ]);
    expect(hrefs("revaiapi#4296, revil-nexus PR #1456 and revil-nexus #1453")).toEqual([
      "https://github.com/revdotcom/revaiapi/pull/4296",
      "https://github.com/revdotcom/revil-nexus/pull/1456",
      "https://github.com/revdotcom/revil-nexus/pull/1453",
    ]);
  });

  it("keeps the whole reference as the link text", () => {
    expect(pullRequestReferences("ship revil-nexus PR #1456 today", projects)).toEqual([
      {
        index: 5,
        text: "revil-nexus PR #1456",
        href: "https://github.com/revdotcom/revil-nexus/pull/1456",
      },
    ]);
  });

  it("leaves a bare number, an unknown repository and headings alone", () => {
    expect(hrefs("PR #1456 is up")).toEqual([]);
    expect(hrefs("somerepo#12 and issue #3")).toEqual([]);
    expect(hrefs("path/to/file#L12")).toEqual([]);
  });

  it("marks a bare PR number for the thread's repository, which a thread without one leaves as text", () => {
    const parts = linkPullRequests([{ type: "text", value: "PR #12, pull request #7 and #3" }]);
    const hrefs = parts.flatMap((part) =>
      part.type === "element" ? [String(part.properties.href)] : [],
    );
    expect(hrefs).toEqual(["#helios-pull-request-12", "#helios-pull-request-7"]);
    expect(threadPullRequestHref(hrefs[0], undefined, projects)).toBeNull();
    expect(threadPullRequestHref("https://example.com", undefined, projects)).toBe(
      "https://example.com",
    );
  });
});
