import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { presentThreadShell } from "@t3tools/client-runtime/state/shell";
import { linearIssueUrl } from "@t3tools/contracts";
import { sanitizeLinkedPrompt } from "@t3tools/shared/promptLinks";
import { useNavigate } from "@tanstack/react-router";
import { part, plural, useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { placeLinkedPrompt } from "~/components/promptLinks/linkedPrompt";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useThreadActions } from "~/hooks/useThreadActions";
import { useArchivedThreadSnapshots } from "~/lib/archivedThreadsState";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { allReachableShellsLiveAtom } from "~/state/shell";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Notice, ROW_LINK_CLASS, rowLinkProps } from "./ListParts";
import { heliosInboxLive, pickOrchestrator } from "./state";
import { TicketCard } from "./TicketCard";
import { startTicketThreadBrief, ticketThreads, ticketThreadState } from "./ticketThreads";

const refOf = (thread: EnvironmentThreadShell) => ({
  environmentId: thread.environmentId,
  threadId: thread.id,
});

/**
 * Where a `helios://ticket/<key>` link lands. It opens the newest thread working on the ticket,
 * bringing it back from Settled or Archived first, and says how many others there are; `all`
 * lists them instead. With none, it offers to start one through Home.
 */
export function TicketPage(props: { readonly ticketKey: string; readonly showAll: boolean }) {
  const key = props.ticketKey.toUpperCase();
  const gt = useGT();
  const navigate = useNavigate();
  const threadActions = useThreadActions();
  const environmentId = usePrimaryEnvironmentId();
  const inbox = useEnvironmentQuery(
    environmentId === null ? null : heliosInboxLive({ environmentId, input: {} }),
  );
  const live = useQuietThreadShells();
  const shellsReady = useAtomValue(allReachableShellsLiveAtom);
  const archived = useArchivedThreadSnapshots(environmentId === null ? [] : [environmentId]);
  const projects = useProjects();
  const [opening, setOpening] = useState(false);

  const ready =
    environmentId !== null &&
    shellsReady &&
    !archived.isLoading &&
    (inbox.data !== null || inbox.error !== null);
  const archivedShells = archived.snapshots.flatMap(({ environmentId: id, snapshot }) =>
    snapshot.threads.map((thread) => presentThreadShell(id, thread)),
  );
  const matches = ready
    ? ticketThreads(key, [...live, ...archivedShells], inbox.data?.threadTickets ?? {})
    : [];
  const projectTitle = new Map(projects.map((project) => [project.id, project.title]));

  const open = async (thread: EnvironmentThreadShell, others: number) => {
    setOpening(true);
    const state = ticketThreadState(thread);
    if (state === "archived") await threadActions.unarchiveThread(refOf(thread));
    if (state === "settled") await threadActions.unsettleThread(refOf(thread));
    setOpening(false);
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(refOf(thread)),
      replace: true,
    });
    if (others > 0) {
      toastManager.add({
        type: "info",
        title: gt`Opened the newest thread for ${{ key }}`,
        description: gt`${plural(
          { count: others },
          {
            one: part`${{ count: others }} other thread works on it.`,
            other: part`${{ count: others }} other threads work on it.`,
          },
        )}`,
        actionProps: {
          children: gt`Show all`,
          onClick: () =>
            void navigate({ to: "/ticket/$key", params: { key }, search: { all: true } }),
        },
      });
    }
  };

  const handled = useRef<string | null>(null);
  const newest = matches[0];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a ticket link opens its newest thread once the thread lists have loaded
  useEffect(() => {
    if (props.showAll || newest === undefined || handled.current === key) return;
    handled.current = key;
    void open(newest, matches.length - 1);
  });

  const orchestrator = pickOrchestrator(live);
  const startThread = () => {
    if (orchestrator === null) {
      void navigate({ to: "/orchestrator" });
      return;
    }
    placeLinkedPrompt(refOf(orchestrator), sanitizeLinkedPrompt(startTicketThreadBrief(key)));
    void navigate({ to: "/orchestrator" });
  };

  return (
    <SidebarInset {...workspaceAreaProps("ticket", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="truncate font-medium text-sm">
          <TicketCard
            id={key}
            link={
              <a href={linearIssueUrl(key)} target="_blank" rel="noreferrer">
                {key}
              </a>
            }
          />
        </h1>
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 px-4 py-5">
          {!ready || (opening && !props.showAll) || (!props.showAll && newest !== undefined) ? (
            <p className="px-1 text-muted-foreground text-sm">
              {gt`Looking for the threads working on ${{ key }}…`}
            </p>
          ) : matches.length === 0 ? (
            <>
              <Notice>{gt`No thread works on ${{ key }} yet.`}</Notice>
              <div>
                <Button onClick={startThread}>{gt`Start a thread for this ticket`}</Button>
              </div>
              <p className="px-1 text-muted-foreground text-xs">
                {gt`Home gets a brief to send: read the ticket and its comments, then propose the next step, posting nothing without your words.`}
              </p>
            </>
          ) : (
            <div className="flex flex-col divide-y divide-border rounded-lg border">
              {matches.map((thread) => (
                <div
                  key={thread.id}
                  className={`${ROW_LINK_CLASS} flex items-center gap-3 px-4 py-3`}
                  {...rowLinkProps(thread.title, () => void open(thread, 0))}
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm">{thread.title}</span>
                    <span className="truncate text-muted-foreground text-xs">
                      {projectTitle.get(thread.projectId) ?? ""}
                    </span>
                  </div>
                  {ticketThreadState(thread) === "active" ? null : (
                    <span className="shrink-0 text-muted-foreground text-xs">
                      {ticketThreadState(thread) === "archived" ? gt`Archived` : gt`Settled`}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
