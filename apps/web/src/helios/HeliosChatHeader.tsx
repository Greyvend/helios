import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import type { ComponentProps } from "react";

import { ChatHeader } from "~/components/chat/ChatHeader";
import { useThreadShell } from "~/state/entities";
import { isOrchestrator, isProjectHome } from "./state";
import { useOpenProjectHome } from "./useOpenProjectHome";

/**
 * Home shows no title, rename, menu or project above the orchestrator's chat; a project's main
 * chat shows just its project. Elsewhere the project crumb opens the project's main chat.
 */
export function HeliosChatHeader(props: ComponentProps<typeof ChatHeader>) {
  const gt = useGT();
  const openHome = useOpenProjectHome();
  const thread = useThreadShell(
    scopeThreadRef(props.activeThreadEnvironmentId, props.activeThreadId),
  );
  if (thread !== null && isOrchestrator(thread))
    return <div className="min-w-0 flex-1" data-helios-empty-header />;
  const project = props.activeProject;
  const toHome = project !== null && !project.isScratch;
  return (
    <ChatHeader
      {...props}
      projectHome={thread !== null && isProjectHome(thread)}
      {...(toHome
        ? {
            onNewThreadInProject: () => void openHome(project),
            projectCrumbLabel: gt`Open the main chat of ${{ project: project.title }}`,
          }
        : {})}
    />
  );
}
