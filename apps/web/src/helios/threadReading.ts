import { useState } from "react";

import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";

export type ThreadMessageRow = Extract<MessagesTimelineRow, { kind: "message" }>;

export const isThreadMessageRow = (row: MessagesTimelineRow): row is ThreadMessageRow =>
  row.kind === "message" && row.message.role !== "system";

type ReadCursor = Pick<ThreadMessageRow, "id" | "createdAt">;

/** Serge's own messages are never news to him; agents, other threads and schedules are. */
const fromSerge = ({ message }: ThreadMessageRow) =>
  message.role === "user" &&
  message.createdBy !== "agent" &&
  message.senderThreadId === undefined &&
  message.linkedSender === undefined &&
  message.scheduledTaskId === undefined;

function firstUnreadMessage(
  messages: ReadonlyArray<ThreadMessageRow>,
  through: ReadCursor,
): ThreadMessageRow | undefined {
  const index = messages.findIndex((row) => row.id === through.id);
  const start =
    index < 0
      ? messages.findIndex((row) => Date.parse(row.createdAt) > Date.parse(through.createdAt))
      : index + 1;
  if (start < 0) return undefined;
  return messages.slice(start).find((row) => !fromSerge(row));
}

const rememberedReadCursors = new Map<string, ReadCursor>();

export function useThreadReading(
  threadKey: string | null,
  messages: ReadonlyArray<ThreadMessageRow>,
  following: boolean,
) {
  const opening = () => ({
    threadKey,
    through: threadKey === null ? undefined : rememberedReadCursors.get(threadKey),
    dividerId: undefined as string | undefined,
  });
  const [visit, setVisit] = useState(opening);
  const current = visit.threadKey === threadKey ? visit : opening();
  if (current !== visit) setVisit(current);

  const firstUnread =
    current.through === undefined ? undefined : firstUnreadMessage(messages, current.through);
  const unreadCount =
    firstUnread === undefined
      ? 0
      : messages.slice(messages.indexOf(firstUnread)).filter((row) => !fromSerge(row)).length;
  const dividerId = current.dividerId ?? (!following ? firstUnread?.id : undefined);

  const markThrough = (row: ThreadMessageRow) => {
    if (threadKey === null) return;
    const previous = rememberedReadCursors.get(threadKey) ?? current.through;
    if (row.id === previous?.id) return;
    if (previous !== undefined) {
      const unread =
        previous === current.through ? firstUnread : firstUnreadMessage(messages, previous);
      if (unread === undefined) return;
      const start = messages.indexOf(unread);
      if (messages.indexOf(row) < start) return;
    }
    const through = { id: row.id, createdAt: row.createdAt };
    rememberedReadCursors.delete(threadKey);
    rememberedReadCursors.set(threadKey, through);
    if (rememberedReadCursors.size > 100) {
      const oldest = rememberedReadCursors.keys().next().value;
      if (oldest !== undefined) rememberedReadCursors.delete(oldest);
    }
    setVisit({ threadKey, through, dividerId });
  };

  return { firstUnread, dividerId, unreadCount, markThrough };
}

export function findThreadExchanges(
  rows: ReadonlyArray<MessagesTimelineRow>,
): Map<
  string,
  { readonly request: ThreadMessageRow; readonly start: number; readonly end: number }
> {
  const exchanges = new Map<
    string,
    { readonly request: ThreadMessageRow; readonly start: number; readonly end: number }
  >();
  let request: ThreadMessageRow | undefined;
  let start = 0;
  for (const [index, row] of rows.entries()) {
    if (row.kind === "message" && row.message.role === "user") {
      request = row;
      start = index;
      continue;
    }
    if (!request) continue;
    if (row.kind !== "message" && row.kind !== "assistant-meta") continue;
    if (
      row.message.role !== "assistant" ||
      row.message.runId !== request.message.runId ||
      (row.projectedItem?.item.type === "assistant_message" &&
        row.projectedItem.item.delivery === "async")
    ) {
      request = undefined;
      continue;
    }
    const complete = row.kind === "assistant-meta" || row.showAssistantMeta;
    if (complete && !row.assistantCopyStreaming && !row.message.streaming) {
      exchanges.set(request.id, { request, start, end: index });
      request = undefined;
    }
  }
  return exchanges;
}
