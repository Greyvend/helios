import type { EnvironmentId, HeliosAppUpdate } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import { useEffect } from "react";

import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { useAtomCommand } from "~/state/use-atom-command";
import { recordActivity } from "./activity";
import { heliosAppUpdateApply } from "./state";
import { keepOnClearAll } from "./ToastStack";

// One toast per build, however often the nav remounts.
let toastedCommit: string | null = null;

export function HeliosUpdateButton(props: {
  readonly environmentId: EnvironmentId;
  readonly update: HeliosAppUpdate;
}) {
  const gt = useGT();
  const apply = useAtomCommand(heliosAppUpdateApply, { label: "helios app update" });
  const { environmentId, update } = props;
  const restart = () => void apply({ environmentId, input: { commit: update.commit } });
  const title = gt("Helios rebuilt");
  const description = `${update.subject} (${update.commit.slice(0, 7)})`;
  const restartLabel = gt("Restart", { $context: "button: restart the app to apply an update" });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the toast manager lives outside React; show it once per staged build.
  useEffect(() => {
    if (toastedCommit === update.commit) return;
    toastedCommit = update.commit;
    recordActivity({ id: `rebuilt:${update.commit}`, kind: "rebuilt", title, detail: description });
    const id = toastManager.add({
      type: "info",
      title,
      description,
      timeout: 0,
      actionProps: {
        children: restartLabel,
        onClick: () => {
          toastManager.close(id);
          restart();
        },
      },
    });
    keepOnClearAll(id);
  });

  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={gt("Restart to update")}
      title={`${gt("Restart to update")}: ${description}`}
      onClick={restart}
    >
      <RefreshCwIcon className="text-success-foreground" />
    </Button>
  );
}
