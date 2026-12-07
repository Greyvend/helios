import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import type { ElementContent } from "hast";

import { readProjects, readThreadShell } from "~/state/entities";
import { linkMatches } from "./ticketAutolinks";

// `owner/repo#12`, or a known repository's name before `#12`, ` #12` or ` PR #12`.
const REFERENCE =
  /(?<![\w./-])(?:([\w.-]+)\/([\w.-]+)#([1-9]\d*)|([\w.-]+)(?:#| #| PR #)([1-9]\d*))(?![\w])/giu;

// `PR #12` or `pull request #12` with no repository: the thread's own repository, found at render.
const BARE = /(?<![\w./#-])(?:PR|pull request) #([1-9]\d*)(?![\w])/giu;
const BARE_HREF = "#helios-pull-request-";

/** GitHub repositories of Serge's projects by name (`revaiapi` → `revdotcom/revaiapi`). */
function knownRepositories(projects: ReadonlyArray<EnvironmentProject>) {
  const known = new Map<string, string>();
  for (const { repositoryIdentity: identity } of projects) {
    if (identity?.provider !== "github" || !identity.owner || !identity.name) continue;
    known.set(identity.name.toLowerCase(), `${identity.owner}/${identity.name}`);
  }
  return known;
}

/** Pull request references in chat text, linked to GitHub so they preview like any PR link. */
export function pullRequestReferences(
  text: string,
  projects: ReadonlyArray<EnvironmentProject> = readProjects(),
) {
  if (!text.includes("#")) return [];
  const known = knownRepositories(projects);
  const links: Array<{ index: number; text: string; href: string }> = [];
  for (const match of text.matchAll(REFERENCE)) {
    const [matched, owner, repo, qualifiedNumber, name, number] = match;
    const repository =
      owner && repo ? `${owner}/${repo}` : name ? known.get(name.toLowerCase()) : undefined;
    const pull = qualifiedNumber ?? number;
    if (repository === undefined || pull === undefined) continue;
    links.push({
      index: match.index,
      text: matched,
      href: `https://github.com/${repository}/pull/${pull}`,
    });
  }
  return links;
}

function barePullRequests(text: string) {
  return Array.from(text.matchAll(BARE), (match) => ({
    index: match.index,
    text: match[0],
    href: `${BARE_HREF}${match[1]}`,
  }));
}

export const linkPullRequests = (parts: ElementContent[]) =>
  linkMatches(
    linkMatches(parts, (text) => pullRequestReferences(text)),
    barePullRequests,
  );

/**
 * A bare `PR #12` link points at the GitHub pull request in the thread's project, or `null` when
 * that project has no GitHub repository. Any other href passes through.
 */
export function threadPullRequestHref(
  href: string | undefined,
  threadRef: ScopedThreadRef | undefined,
  projects: ReadonlyArray<EnvironmentProject>,
): string | undefined | null {
  if (!href?.startsWith(BARE_HREF)) return href;
  const projectId = threadRef ? readThreadShell(threadRef)?.projectId : undefined;
  if (projectId === undefined) return null;
  const identity = projects.find(
    (project) => project.id === projectId && project.environmentId === threadRef?.environmentId,
  )?.repositoryIdentity;
  if (identity?.provider !== "github" || !identity.owner || !identity.name) return null;
  return `https://github.com/${identity.owner}/${identity.name}/pull/${href.slice(BARE_HREF.length)}`;
}
