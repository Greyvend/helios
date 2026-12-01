import { createFileRoute } from "@tanstack/react-router";

import { OrchestratorPage } from "../helios/OrchestratorPage";

export const Route = createFileRoute("/_chat/orchestrator")({ component: OrchestratorPage });
