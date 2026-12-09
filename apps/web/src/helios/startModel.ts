import { useAtomValue } from "@effect/atom-react";
import type { ModelSelection } from "@t3tools/contracts";

import { primaryServerProvidersAtom } from "~/state/server";

/** The model a main chat starts on: a ready Claude provider first, else any ready provider. */
export function useStartModelSelection(): ModelSelection | null {
  const providers = useAtomValue(primaryServerProvidersAtom);
  const available = providers.filter(
    (provider) =>
      provider.enabled &&
      provider.status === "ready" &&
      provider.auth.status !== "unauthenticated" &&
      provider.models.length > 0,
  );
  const provider =
    available.find((candidate) => candidate.driver.toLowerCase().includes("claude")) ??
    available[0];
  const model =
    provider?.models.find((candidate) => candidate.isDefault === true) ?? provider?.models[0];
  return provider === undefined || model === undefined
    ? null
    : { instanceId: provider.instanceId, model: model.slug };
}
