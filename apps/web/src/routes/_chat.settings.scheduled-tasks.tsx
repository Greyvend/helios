import { createFileRoute, redirect } from "@tanstack/react-router";
import { validateScheduledTasksSearch } from "../components/settings/scheduledTasksSettings.logic";

import { ScheduledTasksSettings } from "../components/settings/ScheduledTasksSettings";

function SettingsScheduledTasksRoute() {
  const target = Route.useSearch();
  return <ScheduledTasksSettings {...target} />;
}

export const Route = createFileRoute("/_chat/settings/scheduled-tasks")({
  validateSearch: validateScheduledTasksSearch,
  // Helios edits schedules on its Schedules view; links to a task's editor open it there.
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/schedules", search, replace: true });
  },
  component: SettingsScheduledTasksRoute,
});
