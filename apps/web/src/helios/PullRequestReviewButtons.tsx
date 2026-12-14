import type { EnvironmentId, PullRequestDetailView, PullRequestRef } from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { CheckIcon, LinkIcon, MessageSquareIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState } from "react";

import { readableFailure } from "~/components/pullRequest/pullRequestDetail.logic";
import {
  pullRequestReviewKey,
  usePendingReviewComments,
  usePullRequestReviewStore,
} from "~/components/pullRequest/pullRequestReviewStore";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useAtomCommand } from "~/state/use-atom-command";

/** Copies the PR's link on its host (GitHub), so it can be pasted anywhere. */
function CopyLinkButton(props: { url: string }) {
  const gt = useGT();
  const copy = async () => {
    try {
      await writeTextToClipboard(props.url);
      toastManager.add(stackedThreadToast({ type: "success", title: gt`PR link copied` }));
    } catch {
      toastManager.add(stackedThreadToast({ type: "error", title: gt`Couldn't copy the PR link` }));
    }
  };
  return (
    <SharedTooltipTrigger
      label={gt`Copy PR link`}
      render={
        <Button
          size="icon-xs"
          variant="outline"
          aria-label={gt`Copy PR link`}
          onClick={() => void copy()}
        />
      }
    >
      <LinkIcon />
    </SharedTooltipTrigger>
  );
}

/**
 * Copy link, then Approve and Comment beside the PR's primary action. Approve acts on the first click; with a
 * review already started (line comments or a summary) it opens that review instead, so nothing
 * goes out unseen.
 */
export function PullRequestReviewButtons(props: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  detail: PullRequestDetailView;
  shownHeadSha: string | undefined;
  onComment: () => void;
  onReview: () => void;
  onApproved: () => void;
}) {
  const gt = useGT();
  const { detail, reference } = props;
  const [pending, setPending] = useState(false);
  const submitReview = useAtomCommand(pullRequestEnvironment.submitReview, {
    reportFailure: false,
  });
  const reviewKey = pullRequestReviewKey(reference);
  const pendingComments = usePendingReviewComments(reference);
  const summaryStarted = usePullRequestReviewStore(
    (store) => (store.summaries[reviewKey] ?? "").trim().length > 0,
  );

  const open = detail.state === "open";
  const canComment = open && detail.capabilities.comment && detail.viewerPermissions.comment;
  const canApprove =
    open &&
    detail.capabilities.review.verdicts.includes("approve") &&
    detail.viewerPermissions.verdicts.includes("approve");

  const approve = async () => {
    if (pendingComments.length > 0 || summaryStarted) {
      props.onReview();
      return;
    }
    setPending(true);
    const result = await submitReview({
      environmentId: props.environmentId,
      input: {
        ...reference,
        ...(props.shownHeadSha === undefined ? {} : { expectedHeadSha: props.shownHeadSha }),
        verdict: "approve",
        body: "",
        comments: [],
      },
    });
    setPending(false);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not approve`,
        description: readableFailure(
          squashAtomCommandFailure(result),
          gt`The host refused the approval.`,
        ),
      });
      return;
    }
    toastManager.add({ type: "success", title: gt`Approved` });
    props.onApproved();
  };

  return (
    <>
      <CopyLinkButton url={detail.url} />
      {canComment ? (
        <Button size="xs" variant="outline" onClick={props.onComment}>
          <MessageSquareIcon />
          {gt({ context: "verb, comment on a pull request" })`Comment`}
        </Button>
      ) : null}
      {canApprove ? (
        <Button size="xs" variant="outline" disabled={pending} onClick={() => void approve()}>
          <CheckIcon />
          {gt`Approve`}
        </Button>
      ) : null}
    </>
  );
}
