import type { TimelineFollow } from "~/components/chat/timelineViewport";

/**
 * Serge reads earlier messages while he sends follow-ups, so a send moves the
 * timeline only when it already sits at the end. From above, only the Scroll to
 * end button goes there.
 */
export function sendFollowsEnd(follow: TimelineFollow): boolean {
  return follow.mode === "following" || follow.atEnd;
}
