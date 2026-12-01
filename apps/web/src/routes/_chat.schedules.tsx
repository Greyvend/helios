import { createFileRoute } from "@tanstack/react-router";

import { SchedulesPage } from "../helios/SchedulesPage";

export const Route = createFileRoute("/_chat/schedules")({ component: SchedulesPage });
