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
3. **Track upstream.** `upstream` is `pingdotgg/t3code`. Rebase `helios-2` onto `upstream/main`.

## What Helios adds

| Area        | What it does                                                                                                                                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home        | The orchestrator: one chat, always the main window, with a rail showing what needs you, what is running and the schedules. It is not listed among other threads. It reads the inbox, starts and messages other threads, and reports; the work itself happens in separate threads you can open and take over. |
| Inbox       | Every 5 minutes: Slack, the Linear inbox, Gmail, and threads that wait on you. List view by default with the refresh time; card-stack view behind a switch. Order: clear Slack and Linear, then email, then groom the threads.                                                                               |
| Chats board | Full-screen view of all threads. Starred threads stay on top, the rest stay visible. Group by project or custom group, colored status dots, search, archive.                                                                                                                                                 |
| Schedules   | Every recurring job in one place, with last run, next run and what it found. A watch (say, an upstream PR) runs headless and only reaches the inbox when something changed, so no idle thread hangs around.                                                                                                  |
| PRs         | Your open PRs with CI, review and draft state, a plain-words summary of each, and links to GitHub and the Linear issue.                                                                                                                                                                                      |
| Autopilot   | Hourly. Starts threads for tickets it can finish alone, suggests nearby tickets, fixes lint and CI, moves drafts to ready and squash-merges when it is safe. Each action has a policy: off, ask, or auto.                                                                                                    |
| Malleable   | You can ask the orchestrator to regroup threads, change colors or saved views (data), or to change Helios itself (it opens a thread on this repo).                                                                                                                                                           |

## Where it lives

| Piece                                          | Code                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Inbox store, RPC, MCP tools                    | `apps/server/src/helios/HeliosInbox.ts`, `apps/server/src/mcp/toolkits/helios/`, `packages/contracts/src/helios.ts` |
| Views and sidebar nav                          | `apps/web/src/helios/` (routes `_chat.{orchestrator,inbox,chats,schedules}.tsx` only import from it)                |
| Orchestrator rules, scan and autopilot recipes | `~/work-os/helios/CLAUDE.md`, the orchestrator project's folder, not this repo                                      |

The inbox table is created by the service on start (`CREATE TABLE IF NOT EXISTS`), outside the
numbered migrations, so upstream migrations never collide with it.

Agents get four extra MCP tools: `helios_inbox_read`, `helios_inbox_sync`, `helios_inbox_update`,
and `helios_thread_tag` (groups via `group:<name>`, `helios:system`, `helios:orchestrator`).

## Run it

Node 26 is required (`volta install node@26.13.1`, then put
`~/.volta/tools/image/node/26.13.1/bin` first on `PATH` for this repo).

```sh
corepack pnpm install
T3CODE_HOME="$PWD/.t3" T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD=0 vp run dev
```

Dev state stays in the ignored `.t3`; with auto-bootstrap off the server no longer opens a thread
for the repo folder instead of Home. Open the printed `pairingUrl`, add `~/work-os/helios` as a
project, then **Home → Start orchestrator**. That creates the pinned orchestrator thread and two schedules: the inbox scan
(every 5 min, Sonnet) and autopilot (hourly). Review the autopilot policy table in
`~/work-os/helios/CLAUDE.md` before enabling autopilot on the Schedules page.

## Taking upstream

```sh
git fetch upstream && git rebase upstream/main
```

Expect conflicts only in the hook points: `Sidebar.tsx` (`<HeliosNav />` and the list filter),
`ThreadRouteView.tsx` (`<HeliosHomeFrame>`), `_chat.index.tsx` (`<HeliosHomeRedirect>`), `SidebarChrome.tsx`
(brand mark), `rpc.ts`, `ws.ts`, `runtimeLayer.ts`, `McpHttpServer.ts`, `RpcAuthorization.ts`,
`clientRpcPermissions.ts`, `client.ts` (subscription tag list), `routeTree.gen.ts` (regenerate).
