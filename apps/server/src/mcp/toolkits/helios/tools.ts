import {
  HeliosInboxCreateInput,
  HeliosInboxItem,
  HeliosInboxListInput,
  HeliosTodoistSyncInput,
  HeliosInboxSnapshot,
  HeliosInboxSyncInput,
  HeliosInboxSyncResult,
  HeliosInboxUpdateInput,
  HeliosInboxUpdateResult,
  HeliosJobReportInput,
  HeliosPriorities,
  HeliosPrioritiesSetInput,
  HeliosTodoAskInput,
  OrchestratorMcpFailure,
  ProjectId,
  ThreadId,
  ThreadTag,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import { ProjectStoreV2 } from "../../../orchestration-v2/ProjectStore.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import { ScheduledTaskService } from "../../../scheduledTasks/ScheduledTaskService.ts";

import * as HeliosInbox from "../../../helios/HeliosInbox.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    HeliosInbox.HeliosInbox,
  ],
};

const InboxReadTool = Tool.make("helios_inbox_read", {
  ...shared,
  description:
    "Read the user's Helios To-do: decisions threads wait on (source `helios`) and Inbox items from Slack, Linear and Gmail, with each item's state, the last scan time and today's priorities.",
  parameters: HeliosInboxListInput,
  success: HeliosInboxSnapshot,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const InboxSyncTool = Tool.make("helios_inbox_sync", {
  ...shared,
  description:
    "Replace what the Helios inbox shows for the sources you just scanned. Send every item still waiting on the user, not only new ones; items the user closed stay closed unless there is newer activity.",
  parameters: HeliosInboxSyncInput,
  success: HeliosInboxSyncResult,
}).annotate(Tool.Destructive, false);

const InboxCreateTool = Tool.make("helios_inbox_create", {
  ...shared,
  description:
    "When the user asks to add a to-do, save it in their Inbox without starting a chat. Return the saved item and its ID.",
  parameters: HeliosInboxCreateInput,
  success: HeliosInboxItem,
}).annotate(Tool.Destructive, false);

const TodoAskTool = Tool.make("helios_todo_ask", {
  ...shared,
  description:
    "When a thread's work stops on a decision or review only the user can give, put it on their To-do under Waiting on you, linked to the thread. Ask the decision in `title`, give the context in `summary` (Markdown), and give the options in `suggestions`, a few words each. One open ask per thread: a new one replaces it, and the user's next message in the thread closes it.",
  parameters: HeliosTodoAskInput,
  success: HeliosInboxItem,
}).annotate(Tool.Destructive, false);

const TodoistSyncTool = Tool.make("helios_todoist_sync", {
  ...shared,
  description:
    "Reconcile a complete read of incomplete Todoist tasks due today or overdue. Updates Inbox without changing Todoist or starting threads.",
  parameters: HeliosTodoistSyncInput,
  success: HeliosInboxSyncResult,
}).annotate(Tool.Destructive, false);

const InboxUpdateTool = Tool.make("helios_inbox_update", {
  ...shared,
  description:
    "Change the state of Helios inbox items: done, dismissed, later (with snoozedUntil) or open, and link the thread handling an item.",
  parameters: HeliosInboxUpdateInput,
  success: HeliosInboxUpdateResult,
}).annotate(Tool.Destructive, false);

const JobReportTool = Tool.make("helios_job_report", {
  ...shared,
  description:
    "From a scheduled Helios job: record this run's one-line result so the Schedules page shows it. Call once, at the end of the run.",
  parameters: HeliosJobReportInput,
  success: Schema.Struct({}),
}).annotate(Tool.Destructive, false);

const PrioritiesSetTool = Tool.make("helios_priorities_set", {
  ...shared,
  description:
    "Save the user's priorities for the day, agreed at the daily check-in; the Threads view shows them on top. Send the whole list each time, also to change one item's status.",
  parameters: HeliosPrioritiesSetInput,
  success: HeliosPriorities,
}).annotate(Tool.Destructive, false);

const ThreadTagTool = Tool.make("helios_thread_tag", {
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    SecureRandom.SecureRandom,
  ],
  description:
    "Add or remove a tag on a thread. Helios reads `helios:system` to keep a scheduled job's thread out of the Threads view, `helios:orchestrator` for Home, and `helios:project-home` for a project's main chat. `priority:<urgent|high|medium|low|none>` sets the thread's priority, over its Linear ticket's; keep at most one. Omit `threadId` for this thread.",
  parameters: Schema.Struct({
    threadId: Schema.optional(ThreadId),
    tag: ThreadTag,
    tagged: Schema.Boolean,
  }),
  success: Schema.Struct({ sequence: Schema.Number }),
}).annotate(Tool.Destructive, false);

const ThreadMoveTool = Tool.make("helios_thread_move", {
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectStoreV2,
    ScheduledTaskService,
  ],
  description:
    "List a thread under another project, as Serge asks a project's main chat to include a chat. It keeps its folder, branch and conversation; it must not be running. Omit `threadId` for this thread.",
  parameters: Schema.Struct({ threadId: Schema.optional(ThreadId), projectId: ProjectId }),
  success: Schema.Struct({ moved: Schema.Boolean }),
}).annotate(Tool.Destructive, false);

export const HeliosToolkit = Toolkit.make(
  InboxReadTool,
  InboxSyncTool,
  InboxCreateTool,
  TodoAskTool,
  TodoistSyncTool,
  InboxUpdateTool,
  JobReportTool,
  PrioritiesSetTool,
  ThreadTagTool,
  ThreadMoveTool,
);
