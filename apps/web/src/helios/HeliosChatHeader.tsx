import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ComponentProps } from "react";

import { ChatHeader } from "~/components/chat/ChatHeader";
import { useThreadShell } from "~/state/entities";
import { isOrchestrator, isProjectHome } from "./state";

/**
 * Home shows no title, rename, menu or project above the orchestrator's chat; a project's main
 * chat shows just its project.
 */
export function HeliosChatHeader(props: ComponentProps<typeof ChatHeader>) {
  const thread = useThreadShell(
    scopeThreadRef(props.activeThreadEnvironmentId, props.activeThreadId),
  );
  if (thread !== null && isOrchestrator(thread))
    return <div className="min-w-0 flex-1" data-helios-empty-header />;
  return <ChatHeader {...props} projectHome={thread !== null && isProjectHome(thread)} />;
}
