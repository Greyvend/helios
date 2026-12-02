import { createFileRoute } from "@tanstack/react-router";

import { ThreadsPage } from "../helios/ThreadsPage";

export const Route = createFileRoute("/_chat/threads")({ component: ThreadsPage });
