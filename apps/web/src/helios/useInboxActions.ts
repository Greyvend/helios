import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { HeliosInboxItem, HeliosInboxState, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";

import { newMessageId } from "~/lib/utils";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { readLocalApi } from "~/localApi";
import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { threadEnvironment } from "~/state/threads";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { sourceLabel } from "./SourceIcon";
import { heliosInboxOpen, heliosInboxUpdate, pickOrchestrator } from "./state";

/** What Serge can say to a thread: his own words. */
export type ThreadAnswer = { readonly text: string };

/** The brief a thread started from an item opens with; Serge edits it and picks the project. */
function threadBrief(item: HeliosInboxItem) {
  const from = [sourceLabel(item.source), item.who, item.url].filter(Boolean).join(" · ");
  return [
    item.title,
    item.summary ?? item.quote,
    item.action === undefined ? null : `Needed: ${item.action}`,
    item.decision === undefined ? null : `Decision: ${item.decision}`,
    `From: ${from}`,
  ]
    .filter((line) => line !== null && line !== "")
    .join("\n\n");
}

function tomorrowMorning() {
  const at = new Date();
  at.setDate(at.getDate() + 1);
  at.setHours(9, 0, 0, 0);
  return at.toISOString();
}

export function useInboxActions() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const orchestrator = pickOrchestrator(useQuietThreadShells());
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: true });
  const respondToApproval = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: true,
  });
  const update = useAtomCommand(heliosInboxUpdate, { label: "helios inbox update" });
  const openCommand = useAtomCommand(heliosInboxOpen, { label: "helios inbox open" });
  const navigate = useNavigate();
  const [notice, setNotice] = useState<string | null>(null);
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();

  const sendTo = (thread: EnvironmentThreadShell, text: string) =>
    startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.id,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        dispatchMode: "queue",
        createdAt: new Date().toISOString(),
      },
    });

  /** Moves an item to a new state; false, with a notice, when the server refused it. */
  const setItemState = async (
    item: HeliosInboxItem,
    state: HeliosInboxState,
    threadId?: ThreadId,
  ) => {
    setNotice(null);
    if (environmentId === null) return false;
    const result = await update({
      environmentId,
      input: {
        ids: [item.id],
        state,
        ...(threadId === undefined ? {} : { threadId }),
        ...(state === "later" ? { snoozedUntil: tomorrowMorning() } : {}),
      },
    });
    if (result._tag !== "Success") setNotice(gt`Couldn't update that item. Try again.`);
    return result._tag === "Success";
  };

  /**
   * Answers a Helios thread directly: a reply declines its pending request with that feedback,
   * otherwise the words go to the thread. "open" when only the thread can answer.
   */
  const answerThread = async (thread: EnvironmentThreadShell, answer: ThreadAnswer) => {
    setNotice(null);
    if (thread.hasPendingUserInput) return "open" as const;
    const request = thread.source.pendingRuntimeRequest;
    const result =
      thread.hasPendingApprovals && request !== null
        ? await respondToApproval({
            environmentId: thread.environmentId,
            input: {
              threadId: thread.id,
              requestId: request.id,
              decision: "decline",
              feedback: answer.text,
            },
          })
        : await sendTo(thread, answer.text);
    if (result._tag !== "Success") setNotice(gt`Couldn't reach that thread. Try again.`);
    return result._tag === "Success";
  };

  /** Opens the thread behind an item in Helios; the server imports its session the first time. */
  const openItem = async (item: HeliosInboxItem) => {
    setNotice(null);
    if (environmentId === null) return;
    const opened =
      item.threadId === null ? await openCommand({ environmentId, input: { id: item.id } }) : null;
    const threadId =
      opened === null ? item.threadId : opened._tag === "Success" ? opened.value.threadId : null;
    if (threadId === null) {
      setNotice(gt`Couldn't open that thread. Try again.`);
      return;
    }
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({ environmentId, threadId }),
    });
  };

  /**
   * Opens a new thread in the last used project, its composer holding the item's brief, and hands
   * the item to that thread: it leaves the Inbox, linked to the thread. Resolves false on failure.
   */
  const startThread = async (item: HeliosInboxItem) => {
    if (defaultProjectRef === null) return false;
    const started = await handleNewThread(defaultProjectRef, { prompt: threadBrief(item) });
    return started === null ? false : setItemState(item, "done", started.threadId);
  };

  /** Opens where an item came from: its thread in Helios, else its page in the browser. */
  const openOrigin = (item: HeliosInboxItem) => {
    if (item.threadId !== null || item.source === "claude") return void openItem(item);
    if (item.url === null) return;
    void readLocalApi()
      ?.shell.openExternal(item.url)
      .catch(() => setNotice(gt`Couldn't open that link. Try again.`));
  };

  return {
    orchestrator,
    notice,
    answerThread,
    openOrigin,
    openItem,
    sendTo,
    setItemState,
    startThread: defaultProjectRef === null ? null : startThread,
  };
}
