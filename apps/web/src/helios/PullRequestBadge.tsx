import { resolvePullRequestPreviewTarget } from "@t3tools/client-runtime/change-request-links";
import type { EnvironmentId, ThreadLinkedPullRequest } from "@t3tools/contracts";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { PullRequestLinkPreview } from "~/components/pullRequest/PullRequestLinkPreview";
import { useProjects } from "~/state/entities";

/** A thread's pull request on its Threads row: `#12` linking to GitHub, with T3's PR hover card. */
export function PullRequestBadge(props: {
  readonly environmentId: EnvironmentId;
  readonly pullRequest: ThreadLinkedPullRequest;
}) {
  const projects = useProjects();
  const { number, url } = props.pullRequest;
  const link = (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex shrink-0 items-center gap-0.5 hover:text-foreground hover:underline"
    >
      <PullRequestGlyph.pullRequest className="size-3" />#{number}
    </a>
  );
  const target = resolvePullRequestPreviewTarget({
    environmentId: props.environmentId,
    projects,
    pullRequestsEnabled: true,
    url,
  });
  return target === null ? (
    link
  ) : (
    <PullRequestLinkPreview link={link} originalUrl={url} target={target} />
  );
}
