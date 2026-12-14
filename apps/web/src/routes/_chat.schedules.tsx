import { createFileRoute } from "@tanstack/react-router";

import { validateScheduledTasksSearch } from "../components/settings/scheduledTasksSettings.logic";
import { SchedulesPage } from "../helios/SchedulesPage";

export const Route = createFileRoute("/_chat/schedules")({
  validateSearch: validateScheduledTasksSearch,
  component: SchedulesPage,
});
