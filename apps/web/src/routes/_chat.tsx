import { Outlet, createFileRoute, redirect, useLocation } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";

import { ThreadRouteView } from "../components/ThreadRouteView";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { HeliosPaneSwitch, HeliosPanes } from "../helios/HeliosPanes";
import { HeliosNav } from "../helios/HeliosNav";
import { paneKey, paneStore } from "../helios/panes";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";

function ChatRouteLayout() {
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, modalOpen } = useShownThreadRouteTarget();
  const pathname = useLocation({ select: (location) => location.pathname });
  const layout = useSyncExternalStore(paneStore.subscribe, paneStore.snapshot);
  const [wide, setWide] = useState(false);
  const [viewedPane, setViewedPane] = useState<{ key: string; pathname: string } | null>(null);
  const mainThreadRef = shownTarget?.kind === "server" ? shownTarget.threadRef : null;
  if (!modalOpen && viewedPane !== null && viewedPane.pathname !== pathname) {
    setViewedPane(null);
  }
  const narrowPaneKey =
    !wide &&
    !modalOpen &&
    viewedPane?.pathname === pathname &&
    layout.panes.some((pane) => paneKey(pane) === viewedPane.key)
      ? viewedPane.key
      : null;
  const observeWidth = (node: HTMLDivElement) =>
    observeResize(node, ([entry]) => {
      if (entry) setWide(entry.contentRect.width >= 840);
    });

  return (
    <div className="@container flex min-w-0 flex-1">
      <div
        ref={observeWidth}
        className="flex min-h-0 min-w-0 flex-1 flex-col [--helios-nav-height:calc(var(--workspace-topbar-height)+2rem)] pointer-coarse:[--helios-nav-height:calc(var(--workspace-topbar-height)+2.75rem)] @min-[880px]:[--helios-nav-height:var(--workspace-topbar-height)] @min-[880px]:pointer-coarse:[--helios-nav-height:max(var(--workspace-topbar-height),2.75rem)]"
      >
        <HeliosNav
          inert={modalOpen}
          threadRef={mainThreadRef}
          onNavigate={() => setViewedPane(null)}
          paneControl={
            !wide && layout.panes.length > 0 ? (
              <HeliosPaneSwitch
                panes={layout.panes}
                selectedKey={narrowPaneKey}
                onSelect={(key) => setViewedPane(key === null ? null : { key, pathname })}
              />
            ) : null
          }
        />
        <div className="relative flex min-h-0 min-w-0 flex-1 [--workspace-fixed-controls-top:calc(var(--workspace-controls-top)+var(--helios-nav-height))]">
          <div
            className={cn(
              "flex min-h-0 min-w-0 flex-1 [&>[data-slot=sidebar-inset]]:max-h-full",
              narrowPaneKey !== null && "invisible",
            )}
            inert={narrowPaneKey !== null}
          >
            {shownTarget?.kind === "server" && !modalOpen ? (
              <ThreadLinkPrompt threadRef={shownTarget.threadRef} />
            ) : null}
            {shownTarget ? (
              <ThreadRouteView target={shownTarget} background={modalOpen} />
            ) : modalOpen ? (
              <SidebarInset className="h-dvh" />
            ) : (
              <Outlet />
            )}
          </div>
          <HeliosPanes
            layout={layout}
            mainThreadRef={mainThreadRef}
            hidden={modalOpen}
            wide={wide}
            narrowPaneKey={narrowPaneKey}
          />
        </div>
        {modalOpen ? <Outlet /> : null}
        <GlobalVoiceInputIndicator hidden={modalOpen} />
      </div>
    </div>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    return { appModalPage: isAppModalPage(location.pathname) };
  },
  component: ChatRouteLayout,
  // Every match carries the whole location's params, so this layout sees the thread route's too.
  onEnter: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onStay: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onLeave: () => retainThreadFindForRoute({ modalPage: false, threadRef: null }),
});

function retainThreadFindForRouteMatch(
  modalPage: boolean,
  params: Partial<Record<"environmentId" | "threadId", string>>,
) {
  const target = resolveThreadRouteTarget(params);
  retainThreadFindForRoute({
    modalPage,
    threadRef: target?.kind === "server" ? target.threadRef : null,
  });
}
