import { Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentShellStatus } from "~/state/shell";
import { buildThreadRouteParams, isThreadRouteSnapshotAuthoritative } from "~/threadRoutes";
import { pickOrchestrator } from "./state";

/** `/` is Helios's home once an orchestrator exists; until then T3's own landing stays. */
export function HeliosHomeRedirect(props: { readonly fallback: ReactNode }) {
  const environmentId = usePrimaryEnvironmentId();
  // The cached shell shown on load can predate the orchestrator, so only the server's says "none".
  const authoritative = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(environmentId),
  );
  const orchestrator = pickOrchestrator(useQuietThreadShells());
  if (orchestrator !== null) {
    return (
      <Navigate
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams({
          environmentId: orchestrator.environmentId,
          threadId: orchestrator.id,
        })}
        replace
      />
    );
  }
  return authoritative ? props.fallback : null;
}
