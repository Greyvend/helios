import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { EllipsisIcon, MessageCircleIcon, PencilIcon, SmileIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { ThreadRenameInput } from "~/components/sidebar/SidebarThreadRow";
import { RENAME_FIELD_CLASS } from "./ListParts";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { useProjectGroupUpdate } from "~/hooks/useProjectGroupUpdate";
import { cn } from "~/lib/utils";
import { readEnvironmentScope } from "~/state/session";
import { useUnreadActivity } from "./activity";
import { useOpenProjectHome } from "./useOpenProjectHome";

const ProjectIconPickerDialog = lazy(() =>
  import("~/components/settings/ProjectIconPickerDialog").then((module) => ({
    default: module.ProjectIconPickerDialog,
  })),
);

/**
 * A project's heading on Threads: its icon and name open the project's main chat, and the icon
 * glows while that chat has news. The menu renames the project or changes its icon.
 */
export function ProjectHeading(props: {
  readonly project: EnvironmentProject;
  readonly home: EnvironmentThreadShell | null;
}) {
  const gt = useGT();
  const { project, home } = props;
  const openHome = useOpenProjectHome();
  const { updateProjectGroup } = useProjectGroupUpdate();
  const lit = useUnreadActivity(home?.id ?? null);
  const [draft, setDraft] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const members = [
    { environmentId: project.environmentId, id: project.id, environmentLabel: null },
  ];
  const canEdit = readEnvironmentScope(project.environmentId, AuthOrchestrationOperateScope);

  const rename = () => {
    const title = draft?.trim() ?? "";
    setDraft(null);
    if (title === "" || title === project.title) return;
    void updateProjectGroup(members, { title }, gt`Failed to rename project`);
  };

  return (
    <span className="flex min-w-0 items-center gap-1">
      {draft === null ? (
        <button
          type="button"
          className="flex min-w-0 items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-label={gt`Open the main chat of ${{ project: project.title }}`}
          onClick={() => void openHome(project)}
        >
          <span
            data-helios-lit={lit ? "" : undefined}
            className="inline-flex size-4 shrink-0 items-center justify-center normal-case"
          >
            <ProjectFavicon project={project} className="size-4" />
          </span>
          <span className="truncate">{project.title}</span>
        </button>
      ) : (
        <ThreadRenameInput
          title={draft}
          onTitleChange={setDraft}
          onCommit={rename}
          onCancel={() => setDraft(null)}
          className={cn(
            "h-5 w-48 font-normal text-xs normal-case tracking-normal",
            RENAME_FIELD_CLASS,
          )}
        />
      )}
      {canEdit ? (
        <Menu>
          <span className="inline-flex opacity-0 focus-within:opacity-100 group-hover/heading:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
            <MenuTrigger
              render={<Button variant="ghost-muted" size="icon-xs" />}
              aria-label={gt`Project actions`}
            >
              <EllipsisIcon />
            </MenuTrigger>
          </span>
          {/* Every item moves focus on: to the rename field, the icon picker or the chat. */}
          <MenuPopup align="start" finalFocus={false}>
            <MenuItem onClick={() => void openHome(project)}>
              <MessageCircleIcon />
              {gt`Open main chat`}
            </MenuItem>
            <MenuItem onClick={() => setDraft(project.title)}>
              <PencilIcon />
              {gt`Rename…`}
            </MenuItem>
            <MenuItem onClick={() => setPicking(true)}>
              <SmileIcon />
              {gt`Change icon…`}
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : null}
      {picking ? (
        <Suspense fallback={null}>
          <ProjectIconPickerDialog
            current={project.projectIcon ?? null}
            projectName={project.title}
            open
            onOpenChange={setPicking}
            onSelect={(icon) =>
              void updateProjectGroup(
                members,
                { faviconPath: null, projectIcon: icon },
                gt`Failed to update project icon`,
              )
            }
          />
        </Suspense>
      ) : null}
    </span>
  );
}
