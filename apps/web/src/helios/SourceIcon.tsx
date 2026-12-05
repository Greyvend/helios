import type { HeliosInboxSource } from "@t3tools/contracts";
import { InboxIcon, MessagesSquareIcon } from "lucide-react";
import type { SVGProps } from "react";

import { LinearIcon } from "~/components/Icons";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { cn } from "~/lib/utils";
import markUrl from "../../../../assets/helios/helios-mark-64.png";

/** Where an inbox entry came from; `helios` is a Helios thread waiting on the user. */
export type EntrySource = HeliosInboxSource | "helios";

const SOURCE_LABEL: Record<EntrySource, string> = {
  slack: "Slack",
  linear: "Linear",
  gmail: "Gmail",
  github: "GitHub",
  claude: "Thread",
  helios: "Helios",
  other: "Other",
  todoist: "Todoist",
  manual: "To-do",
};

export const sourceLabel = (source: EntrySource) => SOURCE_LABEL[source];

/** Brand marks keep their own colors in both themes. */
const BRAND = {
  slackBlue: "#36C5F0",
  slackGreen: "#2EB67D",
  slackYellow: "#ECB22E",
  slackRed: "#E01E5A",
  gmailRed: "#EA4335",
  gmailDarkRed: "#C5221F",
};

function SlackMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" {...props}>
      <rect x="9" y="2" width="3" height="9" rx="1.5" fill={BRAND.slackBlue} />
      <rect x="13" y="9" width="9" height="3" rx="1.5" fill={BRAND.slackGreen} />
      <rect x="12" y="13" width="3" height="9" rx="1.5" fill={BRAND.slackYellow} />
      <rect x="2" y="12" width="9" height="3" rx="1.5" fill={BRAND.slackRed} />
    </svg>
  );
}

function GmailMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" {...props}>
      <path
        fill={BRAND.gmailRed}
        d="M2 6.6 12 13.5l10-6.9v10.9a1.5 1.5 0 0 1-1.5 1.5H18v-8.3l-6 4.2-6-4.2V19H3.5A1.5 1.5 0 0 1 2 17.5V6.6Z"
      />
      <path
        fill={BRAND.gmailDarkRed}
        d="M2 5.6a1.6 1.6 0 0 1 2.5-1.3L12 9.6l7.5-5.3A1.6 1.6 0 0 1 22 5.6v1L12 13.5 2 6.6v-1Z"
      />
    </svg>
  );
}

export function SourceIcon(props: { readonly source: EntrySource; readonly className?: string }) {
  const className = cn("size-4 shrink-0", props.className);
  switch (props.source) {
    case "slack":
      return <SlackMark className={className} aria-label={SOURCE_LABEL.slack} />;
    case "gmail":
      return <GmailMark className={className} aria-label={SOURCE_LABEL.gmail} />;
    case "linear":
      return <LinearIcon className={className} aria-label={SOURCE_LABEL.linear} />;
    case "claude":
      return <MessagesSquareIcon className={className} aria-label={SOURCE_LABEL.claude} />;
    case "github":
      return (
        <PullRequestGlyph.pullRequest className={className} aria-label={SOURCE_LABEL.github} />
      );
    case "helios":
      return (
        <img src={markUrl} alt={SOURCE_LABEL.helios} className={cn(className, "rounded-sm")} />
      );
    default:
      return <InboxIcon className={className} aria-label={SOURCE_LABEL.other} />;
  }
}
