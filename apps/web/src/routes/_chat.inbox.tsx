import { createFileRoute } from "@tanstack/react-router";

import { InboxPage } from "../helios/InboxPage";

export const Route = createFileRoute("/_chat/inbox")({ component: InboxPage });
