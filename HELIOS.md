# Helios 2.0

Helios is a thin layer on top of [T3 Code](https://github.com/pingdotgg/t3code). T3 Code supplies the
agent runtime, threads, projects, git and the chat UI. Helios adds one thing T3 Code does not have:
an **orchestrator** that owns a single conversation with you and drives every other thread.

## Rules for this fork

1. **Skin, not fork.** The first Helios fork renamed packages, env vars and CLI flags (285 files) and
   could no longer take upstream changes. This one changes only what a user sees: the icons, the
   product name, and a few hook points. Package names (`@t3tools/*`), env vars and storage keys stay.
2. **Helios code lives in its own folders.** `apps/server/src/helios/`, `apps/web/src/helios/`,
   `packages/contracts/src/helios*.ts`. An upstream file gets at most a one-line hook into them.
3. **Track upstream.** `upstream` is `pingdotgg/t3code`; Helios lives on `main` of
   `Greyvend/helios` (`origin`), with its commits on top of `upstream/main`. No other branches.

## What Helios adds

| Area      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home      | The environment-wide chat. See the [server’s Home instructions](apps/server/src/helios/homeInstructions.ts).                                                                                                                                                                                                                                                                                                                                           |
| Inbox     | A to-do queue for pending Helios questions and approvals, source items, and manually added tasks. Open an item for its details and actions. Use **Add to Inbox** or ask an agent to add a to-do.                                                                                                                                                                                                                                                       |
| Threads   | The dashboard. Today's priorities from the daily check-in on top, each with the threads moving it; then starred threads, threads from other agent apps waiting on you, and the rest grouped by status (Working, Idle), project or custom group; settled threads fold into a dimmed **Settled** section at the bottom. Clicking a row opens the thread in Helios, double-clicking renames it; every row has Go and Reply. The sidebar lists no threads. |
| Risk      | Every decision waiting on you carries a green, yellow or red badge for how much a careless Go could hurt. Go on a red one takes a second click.                                                                                                                                                                                                                                                                                                        |
| Schedules | Every recurring job in one place, with last run, next run and what it found. A watch (say, an upstream PR) runs headless and only reaches the inbox when something changed.                                                                                                                                                                                                                                                                            |
| PRs       | Your open PRs with CI, review and draft state, a plain-words summary of each, and links to GitHub and the Linear issue.                                                                                                                                                                                                                                                                                                                                |
| Autopilot | Hourly. Reviews active work and reports what needs attention. It acts when the user has explicitly approved a policy for that action.                                                                                                                                                                                                                                                                                                                  |
| Malleable | You can ask the orchestrator to regroup threads, change colors or saved views (data), or to change Helios itself (it opens a thread on this repo).                                                                                                                                                                                                                                                                                                     |

## Where it lives

| Piece                            | Code                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Inbox store, RPC, MCP tools      | `apps/server/src/helios/HeliosInbox.ts`, `apps/server/src/mcp/toolkits/helios/`, `packages/contracts/src/helios.ts` |
| Views and sidebar nav            | `apps/web/src/helios/` (routes `_chat.{orchestrator,inbox,threads,schedules,ticket.$key}.tsx` only import from it)  |
| Home setup and scheduled prompts | `apps/web/src/helios/OrchestratorPage.tsx` and `packages/contracts/src/helios.ts`                                   |

The inbox table is created by the service on start (`CREATE TABLE IF NOT EXISTS`), outside the
numbered migrations, so upstream migrations never collide with it.

Agents get six extra MCP tools: `helios_inbox_read`, `helios_inbox_sync`, `helios_inbox_update`,
`helios_job_report` (a scheduled job's one-line result, shown on Schedules),
`helios_priorities_set` (the day's priorities, stored beside the inbox) and `helios_thread_tag`
(`group:<name>`, `risk:<low|medium|high>`, `helios:system`, `helios:orchestrator`).

The inbox is one list of Slack, Linear and Gmail items, ranked by tier then recency; dragging an
item keeps its place on that device. Every Claude Code session on this Mac that is not archived
has a Helios thread (`HeliosThreadOpener`, a pass every 30 seconds): every message and tool call,
across compactions (shown as dividers) and the earlier transcript files a continued session
names, with injected context (reminders, briefs, hook output) as muted rows. Sessions idle for
two weeks start Settled. The thread follows its session until someone continues it in Helios.
Sessions waiting on you also share the inbox table (source `claude`) and sit in **Waiting on you**
on Threads, never named after the app they came from, until you answer, settle or dismiss them;
opening one to read it keeps it there. Archiving a thread, from anywhere, marks the inbox item it
belongs to done. **Go**, **Reply** and **Start a thread** on an item go to Home, which routes work to its project; on a Helios thread they act directly (Go approves its
pending request). The scan rates each decision's risk. Items carry `risk` and Helios threads get a
`risk:` tag. Imported sessions match the closest containing project folder and otherwise appear
under No project.

Ticket ids in any chat message (`NN-2269`, in text, bold, tables, lists or alone in inline code)
link to their Linear issue. Hovering any Linear issue link (in chat, on Threads rows and in the
details window) shows Helios's card: title, status, assignee and last update, read by the server
(`HeliosLinear.ts`) with the Linear key saved under Settings → Source control → Issue trackers. A
click still opens Linear. Without a key the card says so and links to that setting.

A `helios://ticket/NN-1234` link opens that ticket's thread (`helios/TicketPage.tsx`): the newest
thread whose title, branch, linked issue or first message names it, live, settled or archived
(brought back first), with a toast and **Show all** when others exist. With none, **Start a thread
for this ticket** puts a brief in Home's composer for Serge to send. The packaged app owns the
`helios` scheme (Info.plist and `setAsDefaultProtocolClient`), apart from T3 Code's `t3code`, so it
works whether Helios is running or not.

Pull request references in chat (`owner/repo#12`, or a project's repository name before `#12`,
` #12` or ` PR #12`) link to GitHub and show T3 Code's PR hover card; so does the PR number on a
Threads row. A bare `PR #12` stays text, since chat Markdown has no thread context to resolve it.

Every thread notifies: a finished turn, a question, an approval or a failure shows a toast that
stays until closed, whatever the notification settings say (scheduled jobs' threads only on
failure). Closed toasts stay in the Activity Center, the bell that replaces Issues in the sidebar
footer (`helios/ActivityCenter.tsx`); it also keeps each **Helios rebuilt** notice. The list lives
in each device's local storage. Two or more toasts stack (Base UI's stack, which expands on hover
or focus); the top card shows the count and has **Clear all** in its close button's corner
(`helios/ToastStack.tsx`), which turns into that card's close once the pointer is on the card. Clear
all closes every toast but the Restart one and marks the Activity Center read.

Settle is the everyday "not now"; Archive is the rare, permanent one (`helios/settled.ts`). A
thread settles by hand (Settle on its Threads row), after days without activity, or when its PR
merges, and any new activity brings it back. Settled threads sit under **Settled**, below Idle on
Threads: dimmed, and folded each time the view opens. Cmd-K lists matching settled threads last,
folded behind a **Show N settled threads** row (`paletteSettled.tsx`). An archived thread shows an
archive mark beside its title and an **Unarchive** bar where the composer was (`ArchivedBar.tsx`).
The orchestrator's thread tools still find archived threads: `t3_thread_list` and
`t3_thread_search` list title matches last with `archived: true`, and `t3_thread_send` or
`t3_thread_organize` on one unarchives it first (`apps/server/src/helios/archivedThreads.ts`).

Threads open side by side in one window (`helios/HeliosPanes.tsx`): Cmd-click a row on Threads, or
its **Open beside** button, or Cmd-click a thread link in chat, and the thread opens in a pane to the
right of the main view, which can be any page. Each pane is a full chat (T3 Code's embedded
`ChatView`, the one side chats use) with its own composer; its diffs and **Run** open the thread in
the main view, where its panel and terminal live. Plain navigation still replaces the main view, and
a thread moved there leaves its pane. Panes resize by their dividers (mouse or arrow keys), reorder
by dragging their header, and stay across restarts (local storage). Cmd+Option+←/→ moves focus
between the main view and the panes; Cmd+Option+W closes the focused pane. A thread in a pane counts
as on screen: no toast for it, and it is marked read.

The chat composer is compact, like Claude's desktop app (`helios/helios.css`): the field is one
line high and grows with the text, the attach button sits inside it on the left, and the model
and send controls sit on a bare row under it, right at the bottom of the window. The top bar is
36px, just over its 28px icons; on macOS the window buttons move with it.

**Run** on a shell code block in an agent's message (T3 Code's button) now runs the command in a
terminal of its own and tells the thread how it ended: the command, exit code and the tail of its
output, as a message saying Serge ran it (`HeliosTerminalRun.ts`). Its shell exits once the
command's program ends, which is where the exit code comes from; a command that never starts a
program reports without one.

MCP sign-in, and a click in an MCP app (say, Send on a Slack draft), work after the thread's agent
session has ended: `HeliosSignInHelper` starts one cheap turn in a hidden helper thread on the same
provider and goes through it (`McpSignIn.ts`, `McpAppRequests.ts` and `McpAppFrame.tsx` hooks). The
app keeps its own server and the callable-tool check; it asks before any call, since the tool's
read-only flag can't be read without a session. An app that only renders never starts a helper.

## Change Helios (agents read this)

Helios runs as `/Applications/Helios.app`, built from this checkout. To change it:

1. Edit here and run the checks below for what you touched.
2. Commit to `main` and `git push origin main`. Never push to `upstream`.
3. Run `vp run helios:rebuild` (in the background: about 5–10 minutes). It builds `Helios.app`
   and stages it in `~/.helios2/updates`. The running app shows a **Restart** toast in the corner
   and a **Restart to update** row in the sidebar (or both appear when Helios next opens); Serge
   clicks it when he is ready. Never install a build any other way while Helios runs.

A thread a restart cut short resumes once on its own when Helios comes back (T3 Code's restart
continuation, on by default): never a scheduled job, a resume cut again within minutes, a Stop, or a
settled, snoozed or archived thread. Resumes start two seconds apart (`HeliosResume.ts`), and
Threads marks the row **Resumed**.

Restarting quits the app, moves the old bundle to `~/.helios2/updates/previous.app` (move it back
to roll back) and opens the new one. The desktop app keeps its data in `~/.helios2` (`~/.helios` is Helios 1 and links into `~/.t3`), never `~/.t3`.

## Run it in development

Node 26 is required (`volta install node@26.13.1`, then put
`~/.volta/tools/image/node/26.13.1/bin` first on `PATH` for this repo).

```sh
corepack pnpm install
T3CODE_HOME="$PWD/.t3" T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD=0 vp run dev
```

Dev state stays in the ignored `.t3`. Open the printed `pairingUrl`, then choose **Home → Start
orchestrator**, even with an empty project list. Home and its jobs use the environment's managed
scratch space. Projects keep their own working directories and settings. Existing Home and its
built-in jobs move to scratch on server startup with their thread and schedule IDs intact.

See the [server’s Home instructions](apps/server/src/helios/homeInstructions.ts).

Fresh installs have no scheduled jobs. Schedule records and prompts are stored in the environment’s
database. Unbound schedules that start a new thread can follow the environment’s current model
settings. Explicit model selections stay pinned. Bound schedules use their thread’s current model,
including when they start a fresh session in that thread. Fixed-time tasks can specify an IANA zone;
without one they use the server’s zone. Todoist snapshots feed the existing Today section and
reconcile overdue occurrences in Inbox independently of manual to-dos.

## Taking upstream

```sh
git fetch upstream && git rebase upstream/main && git push --force-with-lease origin main
```

Expect conflicts only in the hook points: `Sidebar.tsx` (`<HeliosNav />` and the list filter),
`McpSignIn.ts` (helper fallback), `RpcInstrumentation.ts`, `ws.test.ts`, `agentContextBudget.json`,
`TimelineAssistantRows.tsx` (author name),
`_chat.index.tsx` (`<HeliosHomeRedirect>`), `SidebarChrome.tsx`
(brand mark, `<ActivityCenter>` in place of Issues), `rpc.ts`, `ws.ts`, `runtimeLayer.ts`, `McpHttpServer.ts`, `RpcAuthorization.ts`,
`clientRpcPermissions.ts`, `client.ts` (subscription tag list), `routeTree.gen.ts` (regenerate),
`DesktopStatePaths.ts` (`~/.helios2` home), `DesktopClerk.ts` (`helios://ticket` links, scheme registration), `build-desktop-artifact.ts` (`helios` scheme), `DesktopWebLinkCoordinator.tsx` (`heliosLinkAppPath`), `package.json` (`helios:rebuild`), `ThreadNotificationCoordinator.tsx` (`heliosNotificationSettings`,
`recordThreadActivity`, hanging toasts, toasts while unfocused without desktop notifications),
`SettingsPanels.tsx` (in-app notifications switch fixed on), `_chat.tsx` (`<HeliosPanes>` after the main view),
`ThreadContextChip.tsx` (Cmd-click opens a pane), `ThreadNotificationCoordinator.tsx` also
(`isPaneOpen` counts a pane as on screen), `toast.tsx` (`<ToastStackCorner>` around the top card's close
button, `<ToastStackCount>`), `server.ts`
(`HeliosTerminalRun.layer`, `HeliosLinear.layer`), `useChatTerminalActions.ts` (`beforeWrite`, `useTerminalRunReport`, `usePaneRunHandoff`), `ChatHeader.tsx`
(title double-click and F2 rename, `helios/doubleClick.ts`), `wordsHast.ts` (ticket ids in chat
text link to Linear, `helios/ticketAutolinks.ts`; PR references link to GitHub,
`helios/pullRequestAutolinks.ts`), `ChatMarkdown.tsx` (`<TicketCard>` on Linear
links), `PullRequestsPage.tsx` (repository filter, `helios/RepositoryFilter.tsx`), `ChatView.tsx`
(`HeliosChatHeader`, `ArchivedBar` in place of the composer), `CommandPalette.tsx` (`useSettledPaletteItems`,
`withSettledSection`), `OrchestratorMcpService.ts` (`listThreads` appends archived matches),
`toolkits/orchestrator/handlers.ts` (send unarchives), `toolkits/thread/handlers.ts` (search appends
archived matches, organize unarchives) and `tools.ts` (search `archived` field), `orchestratorMcp.ts`
(list item `archived`), `McpToolAccess.testkit.ts` (`getShellSnapshot`), `toolkits/core.test.ts` (`archivedThreads` in a snapshot mock), `useThreadActions.ts` (`lockOrchestrator`), `useThreadActionMenu.ts`
(`isLockedThread`), `appInit.tsx` (`windowThreadTitle`), `ChatHeader.tsx` (rename field width, `<HeaderStar>` and `<StartThreadButton>` beside the title),
`index.css` (imports `helios/helios.css`), `ChatComposer.tsx` (attach button in the input row),
`ChatView.tsx` (`data-chat-composer-bottom-spacer`), `DesktopWindow.ts` (36px top bar) and
`ThreadRelationshipsControl.browser.test.tsx` (panel below the error toast).
Thread pin copy says Star (menu, palette icons, confirm, toasts, settings, keybinding label) in
`threadActionMenu.logic.ts`, `contextMenuFallback.ts`, `CommandPaletteThreadActions.tsx`,
`useThreadActions.ts`, `useThreadActionMenu.ts`, `useThreadLifecycle.tsx` and the settings files.

Verify with `effect-tsgo tsrs --noEmit` run in each package: `vp run typecheck` caches results and
can report a stale pass.
