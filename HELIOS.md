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

| Area      | What it does                                                                                                                                                                                                                                                                                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home      | The environment-wide chat. See the [server’s Home instructions](apps/server/src/helios/homeInstructions.ts).                                                                                                                                                                                                                                                      |
| To-do     | **Waiting on you**: the decisions Helios threads wait on (questions, approvals, asks), answered right there. **Inbox** below: Slack, Linear and Gmail items and manual to-dos. Use **Add to Inbox** or ask an agent to add a to-do.                                                                                                                               |
| Threads   | Work already underway in Helios. Linked daily priorities appear above starred chats, chats waiting for your input, and the rest grouped by status or project. By project, each project's heading opens its main chat. Settled chats are folded at the bottom. Open a row to enter its chat.                                                                       |
| Risk      | Every decision waiting on you carries a green, yellow or red badge for how much a careless yes could hurt.                                                                                                                                                                                                                                                        |
| Schedules | Every recurring job in one place, with last run, next run and what it found, edited right there (**New schedule**, and Edit, Delete, Run now and on/off on each row; Settings has no page for them). A row opens the job's thread; those threads stay off Threads. A watch (say, an upstream PR) runs headless and only reaches the inbox when something changed. |
| PRs       | Your open PRs with CI, review and draft state, a plain-words summary of each, and links to GitHub and the Linear issue. Every PR's header has a link button that copies its GitHub link; an open PR's also has **Comment** and **Approve**, and Approve acts on the first click.                                                                                  |
| Autopilot | Hourly. Reviews active work and reports what needs attention. It acts when the user has explicitly approved a policy for that action.                                                                                                                                                                                                                             |
| Malleable | You can ask the orchestrator to regroup threads, change colors or saved views (data), or to change Helios itself (it opens a thread on this repo).                                                                                                                                                                                                                |

## Where it lives

| Piece                            | Code                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Inbox store, RPC, MCP tools      | `apps/server/src/helios/HeliosInbox.ts`, `apps/server/src/mcp/toolkits/helios/`, `packages/contracts/src/helios.ts` |
| Views and workspace navigation   | `apps/web/src/helios/` (routes `_chat.{orchestrator,inbox,threads,schedules,ticket.$key}.tsx` only import from it)  |
| Home setup and scheduled prompts | `apps/web/src/helios/OrchestratorPage.tsx` and `packages/contracts/src/helios.ts`                                   |

The inbox table is created by the service on start (`CREATE TABLE IF NOT EXISTS`), outside the
numbered migrations, so upstream migrations never collide with it.

Agents get extra MCP tools: `helios_inbox_read`, `helios_inbox_sync`, `helios_inbox_update`,
`helios_inbox_create`, `helios_todo_ask` (a thread's decision for Serge, under Waiting on you),
`helios_job_report` (a scheduled job's one-line result, shown on Schedules),
`helios_priorities_set` (the day's priorities, stored beside the inbox), `helios_thread_move` (a thread to another project, the way the tab menu's **Move to project** does) and `helios_thread_tag`
(`risk:<low|medium|high>`, `helios:system`, `helios:orchestrator`, `helios:project-home`).

The **To-do** page (the Inbox tab before; its route and tools keep the inbox name) has two
sections. **Waiting on you** holds thread work: each thread's pending question or approval, and the
ask it filed with `helios_todo_ask` when its work stopped on Serge's decision. Every thread is told
to file one (`HELIOS_THREAD_INSTRUCTIONS`); Home files them for the workers that report to it. A
thread keeps one ask, a newer one replaces it, and Serge's next message in that thread closes it
(a message another thread sends does not). An item opens with a reply box that answers the thread.
The tab's count is this section. **Inbox** below holds items from the sources and manual to-dos.
**Scan now** sends the inbox scan job's own prompt to its thread, marked as a manual run, so each
machine reads its sources (say, email by an MCP connector or by Himalaya) the way its job says.
An item's summary shows each line as its own paragraph, with a leading `Label:` in bold
(`InboxDialogs.tsx`). Dragging an item keeps its place on that device. Done, Later, Dismiss or a reply takes the item off
the list at once while the server catches up; a failure brings it back with a notice. Done and a
reply also pop a check over the row and play a short chime (`helios/cheer.ts`). **Start a thread** opens a new thread at once,
in the last used project, with the item's brief in its composer, and takes the item off the list,
done and linked to that thread; pick another project in the draft's headline, then send. Opening a Claude item imports its transcript and shows the chat in Threads.
The chat follows the transcript until someone continues it in Helios. Imported sessions match the
closest project folder and otherwise appear under No project. Archiving a linked thread marks its
Inbox item done.

Ticket ids in any chat message (`NN-2269`, in text, bold, tables, lists or alone in inline code)
link to their Linear issue. Hovering any Linear issue link (in chat, on Threads rows and in the
details window) shows Helios's card: title, status, assignee and last update, read by the server
(`HeliosLinear.ts`) with the Linear key saved under Settings → Source control → Issue trackers. A
click still opens Linear. Without a key the card says so and links to that setting.

A thread's row and details window show one ticket, the one it is about (`topicTicket` in
`helios/state.ts`): an issue Serge linked, else the branch's, the title's, the first one its first
message names, then the first an agent linked. Search and `helios://ticket` links still match every
ticket the thread names.

A `helios://ticket/NN-1234` link opens that ticket's thread (`helios/TicketPage.tsx`): the newest
thread whose title, branch, linked issue or first message names it, live, settled or archived
(brought back first), with a toast and **Show all** when others exist. With none, **Start a thread
for this ticket** puts a brief in Home's composer for Serge to send. The packaged app owns the
`helios` scheme (Info.plist and `setAsDefaultProtocolClient`), apart from T3 Code's `t3code`, so it
works whether Helios is running or not.

Pull request references in chat (`owner/repo#12`, or a project's repository name before `#12`,
` #12` or ` PR #12`) link to GitHub and show T3 Code's PR hover card; so does the PR number on a
Threads row. Merge on a PR (the header button and **Merge now**) and Close (the actions menu and **Close with
comment**) act on the first click; a stack merge and auto-merge still ask to confirm. A bare `PR #12` or `pull request #12` links to that PR in the thread's own GitHub
repository, and stays text when the thread's project has none. Every Claude and Codex turn also
tells the agent to write PRs as full GitHub links or `owner/repo#12`, and a file outside its
folder (say, one read from a PR on GitHub) as its GitHub URL at that commit or its absolute path
(`HELIOS_THREAD_INSTRUCTIONS` in the Home instructions file): a bare file name in Home's chat
resolves against Home's scratch folder.

Every project has a main chat, its own Home under Helios Home (`helios/ProjectHeading.tsx`). A
click on a project's name opens it, not a new thread: the heading on Threads grouped by project, the
project crumb in a chat's header and the project rows in Cmd-K (`helios/useOpenProjectHome.ts`);
**New thread in** stays a new thread. The first click starts it, tagged
`helios:project-home`, and the server gives it standing instructions (`homeInstructions.ts`): it
starts larger work as chats in the project that report back to it, and moves a chat into the project with `helios_thread_move` when asked. A moved thread keeps its folder and branch; its pull requests go with it; a running thread, or one from a linked environment or in a handoff, stays where it is (`apps/server/src/helios/moveThread.ts`). The heading's menu renames the
project or picks its emoji icon (T3 Code's project title and icon). The main chat's header shows
just the project's icon and name, with no path (`HeliosChatHeader.tsx`).

Every thread notifies: a finished turn, a question, an approval or a failure shows a toast,
whatever the notification settings say (scheduled jobs' threads only on failure). Home and a
project's main chat show no toast for a finished turn: the Home sun in the top bar, or the
project's icon on Threads, spins and brightens three times and then glows, breathing slowly, until the chat is opened
(`useUnreadActivity`, `helios.css`). Only opacity loops, so the compositor runs it without a repaint. A question or an
approval stays until closed; the rest close after 5 seconds (`heliosToastTimeout`), the **Helios
rebuilt** one too. Toasts are small cards just under the top bar at the right (`helios.css`). Closed toasts and **Helios rebuilt** notices stay in the Activity Center. Open it with
the bell at the top right of the workspace. The list lives in each device's local storage. Two or more toasts stack (Base UI's stack). A click on the stack
expands it, not a hover; a click outside it or Escape folds it (`StackViewport`). Keyboard focus
still expands it; the top card shows the count and has **Clear all** in its close button's corner
(`helios/ToastStack.tsx`), which turns into that card's close once the pointer is on the card. Clear
all closes every toast, the Restart one too (the top bar's **Restart to update** button stays), and
marks the Activity Center read.

Threads, To-do, Schedules, the tabs and the Activity Center use compact rows and foldable section
bands. Threads and their tabs show the latest run's status independently of unread activity
(`helios/StatusIcon.tsx`) while a thread works, waits on Serge or failed; otherwise they show its
priority as Linear draws it (`helios/PriorityIcon.tsx`): a red square for urgent, then three, two or
one bars running from orange through the text colour to grey, and dashes for none
(`--color-helios-{urgent,high,medium,low}`). The priority is the thread's own `priority:<level>`
tag, set from the row's icon, the tab menu or `helios_thread_tag`, else its topic ticket's Linear
priority, read in one batched request and cached for 5 minutes (`HeliosLinear.priorities`). A blue dot clears when you open the chat. An amber dot stays while a
question, approval, or plan still needs a response. Risk sits where Linear puts priority: bars for low and medium, a red mark for high. The
colours are theme roles (`--color-helios-*` in `helios.css`), so every theme recolours them. Threads
has a filter field (`/` focuses it), a button that folds or unfolds every group (projects, or
Working and Idle), and a **Display** menu for grouping and Tree; each device keeps which groups are
folded. A waiting row shows the first line of what the thread asks.

**Tree** (in **Display** on Threads, remembered per device) shows each thread under the thread that started it:
a fork's parent, the thread whose agent launched it (`t3_thread_launch`, `create_threads`), read
from its first message's sender, or the thread its **Start a thread from here** button came from,
read from the opening `From [title](link):` (`threadParents` from `HeliosInbox.ts`; `helios/families.ts`).
A thread that relaunches another with the same brief takes that thread's parent. A child row is
indented, and a thin neutral line leaves its parent and turns into it with a rounded corner, short
of every icon, as Linear draws sub-issues. Home's threads stay at the top, since Home is not in the list.

Settle is the everyday "not now"; Archive is the rare, permanent one (`helios/settled.ts`). A
thread settles by hand (Settle on its Threads row), after days without activity, or when its PR
merges, and any new activity brings it back. Settled threads sit under **Settled**, below Idle on
Threads: dimmed, and folded each time the view opens. Cmd-K lists matching settled threads last,
folded behind a **Show N settled threads** row (`paletteSettled.tsx`). An archived thread shows an
archive mark beside its title and an **Unarchive** bar where the composer was (`ArchivedBar.tsx`).
The orchestrator's thread tools still find archived threads: `t3_thread_list` and
`t3_thread_search` list title matches last with `archived: true`, and `t3_thread_send` or
`t3_thread_organize` on one unarchives it first (`apps/server/src/helios/archivedThreads.ts`).

Every thread the main view shows gets a tab in a row under the top bar, like Linear's
(`helios/HeliosTabs.tsx`, `helios/tabs.ts`; Home stays a nav tab). ⌘W closes the current tab and
shows the next one; on a pinned tab it first shows a notice at the bottom right, and a second ⌘W
within 3 seconds closes it. ⌃⇧P (Alt+Shift+P off macOS) pins or unpins the tab; pinned tabs sit
first, and a click on a pinned tab's pin unpins it. Ctrl+Tab and Ctrl+Shift+Tab move between tabs, and on desktop Cmd+1…8 pick that tab and
Cmd+9 the last (T3 Code's `thread.jump.N` keys, which picked the removed sidebar's rows). ⌘T, or the
**+** at the row's end, shows a **New tab** while Cmd-K picks what it opens. A tab drags to a new place, and the other tabs slide aside as it moves (dnd-kit's sortable list, as
the right panel's tabs use); and its context menu pins it, splits it into a pane, forks its thread from the latest response, renames its thread in place, copies a link to it (it pastes into a chat as a thread link the agent can read), marks its thread unread (⌘⇧U, Alt+Shift+U off macOS) so it waits on Threads as Completed, moves its thread to another project, settles or un-settles its thread, archives its thread (in red, as on the title's menu), or closes it, the others or those to its right. ⌘W in the terminal, the right panel or a
pane still closes that surface's own tab. The tabs stay across restarts (local storage).

Threads open side by side in one window (`helios/HeliosPanes.tsx`): Cmd-click a row on Threads, or
its **Split** button, or Cmd-click a thread link in chat, and the thread opens in a pane to the
right of the main view, which can be any page. Each pane is a full chat (T3 Code's embedded
`ChatView`, the one side chats use) with its own composer; its diffs and **Run** open the thread in
the main view, where its panel and terminal live. Plain navigation still replaces the main view, and
a thread moved there leaves its pane. Panes resize by their dividers (mouse or arrow keys), reorder
by dragging their header, and stay across restarts (local storage). Cmd+Option+←/→ moves focus
between the main view and the panes; Cmd+Option+W closes the focused pane. A thread in a pane counts
as on screen: no toast for it, and it is marked read.

The chat composer is compact, like Claude's desktop app (`helios/helios.css`): the field is one
line high and grows with the text, the attach button sits inside it on the left, and dictation,
send and stop sit inside it on the right (`helios/composerFieldActions.tsx`; phones keep T3 Code's
footer). While the field has focus, a teal ring like the **New messages** glow runs around it as a
slow wave and its halo pulses (`ComposerGlow`; only transform and opacity loop). Only the small model controls stay on a bare row under it, right at the bottom of the
window. The top bar is 36px, just over its 28px icons; on macOS the window buttons move with it.
It always stays one line: when the named tabs, the brand and the buttons do not fit, the tabs show
only their icons, with the name on hover (`helios/navFit.ts` measures the real widths). Search is
a magnifier icon; Cmd-K still opens it.
A thread's panel toggles (details, terminal drawer, right panel) sit at the end of the top bar
(`helios/titlebarSlots.tsx`), the right panel's maximize toggle at the end of its own tab row, and
Home has no header row of its own.

**Rewind to here** (the undo arrow beside Copy and Fork under a response) removes every message after
that response, so a thread drops a wrong turn without the noise. It reverts the turn of the next
message Serge sent (T3 Code's **Edit from here**, which needs that provider's rollback) but puts
nothing back in the composer; the dialog still offers to revert files too
(`helios/rewindAfterResponse.ts`). The last response has no button: nothing follows it.

No Claude compaction is suggested, asked for or run on an idle thread below the provider's
**Auto-compact after** (Settings → Providers → Claude), when it is set above T3 Code's 200,000-token
floor: the composer's **Compact** chip, **Compact and send** on mobile, idle compaction and Claude's
resume prompt all read it (`heliosCompactionMinTokens` in `packages/contracts/src/heliosCompaction.ts`).

A Claude artifact link (`claude.ai/artifact/…`, `claude.ai/code/artifact/…`) opens in the built-in
browser whatever **Open links in** says (`helios/artifactLinks.ts`); Cmd-click still opens the default
browser.

Settling, snoozing, unstarring or archiving a thread, or discarding a draft, shows a card at the
bottom right for 5 seconds with **⌘Z to undo** (`helios/ThreadUndoNotice.tsx`).

No control shows the hand cursor, as in Linear: links, buttons, rows and tabs keep the arrow
(`helios.css`). Drag, resize, zoom and text cursors stay.

Right-click menus use T3 Code's styled DOM menu (icons, shortcut keys, submenus) on desktop too, not
the native macOS one: `localApi.ts` always calls `showContextMenuFallback`. Menus and popovers are
no-drag in `helios.css`: over the top bar and the tab row, Electron's window-drag area would take
their clicks and hover. While a menu, popover, select or right-click menu is open, the drag regions
are no-drag too: Electron gives a press in a drag region to the window, so the page never saw a
click on an empty part of a header row and the menu stayed open. The header drags the window again
once the menu closes.

Sending a message never scrolls a chat that is scrolled up: the view stays where Serge reads, and
only **Scroll to end** goes to the end (`helios/sendKeepsPlace.ts`). A chat already at its end
still follows the new turn and its output. When messages arrived while Serge was away, the chat opens where he
left it with a teal **New messages** pill above the composer, the count of unread messages on its
corner (`helios/ThreadReadingControls.tsx`); it jumps to the first one. Only messages from agents,
other threads and schedules count: Serge's own messages never show the pill (`helios/threadReading.ts`). Its glow pulses three times
when it shows and each time the count grows, then breathes slowly until it goes.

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

## Install or update Helios on a Mac

Download the Apple silicon or Intel disk image from [Helios Releases](https://github.com/Greyvend/helios/releases/latest)
and drag Helios into Applications. Quit Helios before replacing an existing copy. Builds made
before GitHub releases were introduced need this one-time manual installation.

The [Helios release workflow](.github/workflows/helios-release.yml) packages app changes pushed to
`main` and publishes both Mac installers as one version. Run **Release Helios for macOS** on
`main` to publish on demand. It uses T3 Code's desktop packaging and update feed. Signed releases
include the updater assets, so Helios checks for the newest version when it opens. Until Apple
signing and notarization are configured, releases use disk-image installs. Add the five signing and
notarization secrets from the [release runbook](docs/operations/03_release.md#apple-signing-and-notarization-macos)
to the Helios GitHub repository. The Helios workflow skips the optional T3 Connect passkey profile.

## Change Helios (agents read this)

Helios runs as `/Applications/Helios.app`, built from this checkout. To change it:

1. Edit here and run the checks below for what you touched.
2. Commit to `main` and `git push origin main`. Never push to `upstream`.
3. For an immediate update on this Mac, run `vp run helios:rebuild`. It builds `Helios.app`
   and stages it in `~/.helios2/updates`. The running app shows a **Restart** toast in the corner
   and a **Restart to update** button in the top bar (or both appear when Helios next opens); Serge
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
without one they use the server’s zone. Todoist sync reconciles tasks due today and overdue
occurrences in Inbox. Automation runs stay under Schedules.

## Taking upstream

```sh
git fetch upstream && git rebase upstream/main && git push --force-with-lease origin main
```

Expect conflicts only in the hook points: `__root.tsx` (mounts the workspace without the main sidebar),
`McpSignIn.ts` (helper fallback), `RpcInstrumentation.ts`, `ws.test.ts`, `agentContextBudget.json`,
`TimelineAssistantRows.tsx` (author name),
`_chat.index.tsx` (`<HeliosHomeRedirect>`), `rpc.ts`, `ws.ts`, `runtimeLayer.ts`, `McpHttpServer.ts`, `RpcAuthorization.ts`,
`clientRpcPermissions.ts`, `client.ts` (subscription tag list), `AgentContextBudget.test.ts` (`ProjectStoreV2` mock for `helios_thread_move`), `routeTree.gen.ts` (regenerate),
`DesktopStatePaths.ts` (`~/.helios2` home), `DesktopClerk.ts` (`helios://ticket` links, scheme registration), `build-desktop-artifact.ts` (`helios` scheme), `DesktopWebLinkCoordinator.tsx` (`heliosLinkAppPath`), `package.json` (`helios:rebuild`), `ThreadNotificationCoordinator.tsx` (`heliosNotificationSettings`,
`recordThreadActivity`, `heliosToastTimeout`, toasts while unfocused without desktop notifications),
`SettingsPanels.tsx` (in-app notifications switch fixed on), `_chat.tsx` (`<HeliosPanes>` after the main view, `<HeliosTabs>` under the top bar, one-row `--helios-nav-height`, `--helios-tabs-height`),
`ThreadContextChip.tsx` (Cmd-click opens a pane), `ThreadNotificationCoordinator.tsx` also
(`isPaneOpen` counts a pane as on screen), `toast.tsx` (`<ToastStackCorner>` around the top card's close
button, `<ToastStackCount>`, `<StackViewport>` as the viewport's `render`), `server.ts`
(`HeliosTerminalRun.layer`, `HeliosLinear.layer`), `useChatTerminalActions.ts` (`beforeWrite`, `useTerminalRunReport`, `usePaneRunHandoff`), `ChatHeader.tsx`
(title double-click and F2 rename, `helios/doubleClick.ts`), `wordsHast.ts` (ticket ids in chat
text link to Linear, `helios/ticketAutolinks.ts`; PR references link to GitHub,
`helios/pullRequestAutolinks.ts`), `ChatMarkdown.tsx` (`<TicketCard>` on Linear
links, `threadPullRequestHref` on a bare PR link), `RunExecutionService.ts` (Home and thread
instructions in `appContext`), `PullRequestsPage.tsx` (repository filter, `helios/RepositoryFilter.tsx`),
`PullRequestDetailActions.tsx` and `PullRequestActionsMenu.tsx` (merge and close on the first click, no
confirm; their browser tests follow), `PullRequestCommentForm.tsx` (**Close with comment** on the first click), `PullRequestDetailPanel.tsx` (`<PullRequestReviewButtons>`, copy link and review, before the primary action) and
`PullRequestComposer.tsx` (`openCommentRequest`), `ChatView.tsx`
(`HeliosChatHeader`, `ArchivedBar` in place of the composer), `CommandPalette.tsx` (`useSettledPaletteItems`,
`withSettledSection`, `useOpenProjectHome` for a project row; `CommandPalette.browser.test.tsx` follows), `OrchestratorMcpService.ts` (`listThreads` appends archived matches),
`toolkits/orchestrator/handlers.ts` (send unarchives), `toolkits/thread/handlers.ts` (search appends
archived matches, organize unarchives) and `tools.ts` (search `archived` field), `orchestratorMcp.ts`
(list item `archived`), `McpToolAccess.testkit.ts` (`getShellSnapshot`), `toolkits/core.test.ts` (`archivedThreads` in a snapshot mock), `useThreadActions.ts` (`lockOrchestrator`), `useThreadActionMenu.ts`
(`isLockedThread`), `appInit.tsx` (`windowThreadTitle`), `ChatHeader.tsx` (rename field width and its faint fill in place of a ring, `<HeaderStar>` and `<StartThreadButton>` beside the title, `projectHome` shows only the project, `projectCrumbLabel` for the crumb that opens the main chat),
`showThreadUndoNotice.ts` (exports `threadUndoNoticeSummary`),
`index.css` (imports `helios/helios.css`), `ChatComposer.tsx` (attach button in the input row, `<FieldActions>` around the primary actions and its slot, `<ComposerGlow>` first in the field body),
`PanelLayoutControls.tsx` (`useTitlebarPortal` on the panel toggles and maximize),
`RightPanelTabs.tsx` (`<PanelTabsSlot>` at the end of the tab row),
`useTimelineFollow.ts` (`sendFollowsEnd`, `scrollToEndAfterSend`), `ChatView.tsx` (`scrollToEndAfterSend` for
standalone commands and resume),
`ChatView.tsx` (`data-chat-composer-bottom-spacer`), `DesktopWindow.ts` (36px top bar),
`ThreadRelationshipsControl.browser.test.tsx` (panel below the error toast),
`threadSidebarWidth.ts` (only the width Settings reads; the sidebar is gone) and
`wireTransferBenchmark.integration.test.ts` (Helios service mocks), and for Rewind to here
`MessagesTimeline.logic.ts` (`rewindAfter` on response rows), `TimelineAssistantRows.tsx` (the
button), `timelineRowContext.ts` and `MessagesTimeline.tsx` (`keepComposer` option),
`useTimelineRewind.ts`, `chatViewSend.ts` and `ChatOverlayHosts.tsx` (`keepComposer` skips the
composer restore and words the dialog), `localApi.ts` (the styled menu on desktop), `copyThreadReference.ts` (a **Thread copied** toast after every thread or PR link copy), `browserLinkTarget.ts` (Claude artifact links open in the built-in browser),
`contextMenuFallback.ts` (the `x`, `columns-2`, `arrow-right-to-line` and `signal-high` icons; rows highlight without a fade),
`TimelineOverlays.tsx` (`<NewMessagesButton>` in place of **New messages**), `MessagesTimeline.tsx` (`unreadCount`),
`ScheduledTasksSettings.tsx` (exports its editor and deliveries dialogs for Schedules), `settingsSearch.ts` (no Scheduled tasks entry in the Settings nav),
`_chat.settings.scheduled-tasks.tsx` (redirects to `/schedules`, task links included) and
`ClaudeAdapterV2.ts` (a pinned resume point that compaction dropped resumes at the end; the resume
prompt skips sessions under `heliosCompactionMinTokens`), and for the compaction floor
`contextWindow.ts` (`minTokens`), `ChatView.tsx`, `IdleCompaction.ts` and `IdleCompactionService.ts`.
`threadActionMenu.logic.ts` also marks Archive thread destructive, so it shows in red.
Thread pin copy says Star (menu, palette icons, confirm, toasts, settings, keybinding label) in
`threadActionMenu.logic.ts`, `contextMenuFallback.ts`, `CommandPaletteThreadActions.tsx`,
`useThreadActions.ts`, `useThreadActionMenu.ts`, `useThreadLifecycle.tsx` and the settings files.

Verify with `effect-tsgo tsrs --noEmit` run in each package: `vp run typecheck` caches results and
can report a stale pass.
