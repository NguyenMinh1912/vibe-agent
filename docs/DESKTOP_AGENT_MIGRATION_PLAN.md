# Desktop Agent Migration Plan

> **Status:** Draft. Open questions in §10 must be resolved before Phase 0.

## 1. Goal

Pull every host-touching responsibility out of the Next.js app and into a new
**Electron desktop app** (TypeScript + React). After the migration, the web
tier owns business logic, persistence, and UI; the desktop tier owns:

- The user's source code on disk (project repos, git worktrees)
- Spawning and managing the `claude` CLI
- `tmux` and PTY orchestration, terminal I/O streaming
- Local git operations (`git worktree`, `git diff`, `git push`, `gh`)
- Filesystem browse + project-file search
- Launching VS Code

The web app communicates with the desktop app over a network protocol; it
never shells out, never reads project files, never knows where a worktree
lives on disk.

## 2. Today: what's "host-side" in the Next.js codebase

These are the modules that must move (or be replaced by remote calls). Full
file map kept in PR-time notes; summary here.

| Concern                | Files (in `src/`)                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| Worktrees              | `server/sessions/worktree.ts`                                                                             |
| tmux / PTY             | `server/sessions/tmux.ts`, `server/terminal/global-terminal.ts`                                           |
| Claude agent runtime   | `server/sessions/agent/{process-launcher,runner,event-bus,event-store,run-registry,reconciler,index}.ts`  |
| Filesystem             | `server/filesystem/{browse,search-project-files}.ts`                                                      |
| Git / PR               | `server/issues/{diff,pr}.ts`                                                                              |
| Editor                 | `server/editor.ts`                                                                                        |
| Streaming endpoints    | `app/api/v1/sessions/[id]/stream`, `.../agent/events`, `app/api/v1/global-terminal/[id]/stream`           |
| Input endpoints        | `app/api/v1/sessions/[id]/input`, `app/api/v1/global-terminal/[id]/input`, `.../agent/messages`           |
| Lifecycle endpoints    | `app/api/v1/issues/[id]/{open-editor,open-terminal,pr,diff,cleanup}`, `.../sessions/...`                  |
| Schema fields w/ host semantics | `projects.{repoPath,previewScript,vscodeSshHost}`, `sessions.{worktreePath,branchName,tmuxSessionName,agentTmuxSessionName,agentNdjsonOffset,agentClaudeSessionId}`, `global_terminals.{cwd,tmuxName}` |

In-memory singletons that need a new home (desktop process):

- `RunRegistry` — active agent runs by sessionId
- `AgentEventBus` — event subscriptions per sessionId
- `AgentEventStore` — per-session write queue + DB broadcast
- `terminals` map in `global-terminal.ts`

## 3. Target architecture

```
┌─────────┐           ┌──────────────┐  HTTP+WS (RPC)   ┌───────────────────┐
│ Browser │ ──HTTP──▶ │  Web (Next)  │ ───────────────▶ │ Desktop (Electron)│
│ (xterm) │ ◀─SSE/WS─ │              │ ◀─event stream── │   main process    │
└─────────┘           │  Postgres    │                  │  ┌──────────────┐ │
                      └──────────────┘                  │  │ host modules │ │
                                                        │  │ tmux,git,pty │ │
                                                        │  └──────────────┘ │
                                                        │  Renderer (React) │
                                                        └───────────────────┘
```

- **Browser** keeps a single origin (the web app). It never talks to the
  desktop directly in v1. (See §10 Q2 for "browser ↔ desktop direct"
  alternative.)
- **Web app** is now stateless w.r.t. the host. Every host action is an RPC
  to the desktop agent. Streaming endpoints (`stream`, `agent/events`) become
  proxies that forward bytes/events from desktop to browser unchanged.
- **Desktop app**:
  - **Main process:** boots an HTTP+WS server bound to `127.0.0.1:<port>`,
    runs all host modules (worktree, tmux, agent runtime, filesystem).
  - **Renderer:** React UI for pairing, status, logs, settings. Not a
    user-facing replacement for the web UI — it's the control panel for the
    agent itself.

### 3.1 Process & data ownership

| Owner       | Owns                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------- |
| **Web/Postgres** | Users, projects (logical metadata), issues, sessions (logical row), agent events, comments, agent configs, MCP configs |
| **Desktop/local** | Worktree directory state, tmux session names + status, NDJSON offset, exit-sentinel files in `/tmp`, terminal log files, in-memory event bus + run registry |

`projects.repoPath` stays in Postgres — it's the user-configured pointer the
desktop needs in order to know what to operate on. But the **interpretation**
of that path (does it exist? is it a repo? what worktrees are in
`.worktrees/`?) becomes desktop-only.

`sessions.tmuxSessionName`, `agentNdjsonOffset`, `worktreePath`, etc. are
trickier — they're persisted state that survives restarts. Two options
discussed in §10 Q3.

## 4. Boundary contract

A new package `packages/host-protocol` defines the RPC surface as Zod
schemas + TS types, consumed by both apps.

### 4.1 RPC methods (request/response)

```
# Worktrees
ensureIssueWorktree({ projectId, issueKey })            -> { path, branch, created }
removeIssueWorktree({ projectId, issueKey })            -> { removed }

# Sessions
startSession({ sessionId, issueId, ... })               -> { tmuxName, worktreePath }
sendInput({ sessionId, data })                          -> {}
stopSession({ sessionId })                              -> {}

# Agent
sendAgentMessage({ sessionId, prompt, model, mode })    -> { runId }
cancelAgentRun({ sessionId })                           -> {}
resumeAgentInTerminal({ sessionId })                    -> { tmuxName }

# Global terminals
createGlobalTerminal({ userId, cwd })                   -> { id, tmuxName }
sendGlobalTerminalInput({ id, data })                   -> {}
deleteGlobalTerminal({ id })                            -> {}

# Filesystem / git
browseFolder({ path })                                  -> { entries }
searchProjectFiles({ projectId, query })                -> { matches }
getIssueDiff({ issueId })                               -> { diff }
createPullRequest({ issueId, title, body })             -> { url }
openInVSCode({ projectId, issueId? })                   -> { opened, remoteUrl? }

# Lifecycle
health()                                                -> { ok, version, capabilities }
listRunningSessions()                                   -> [{ sessionId, tmuxName, status }]
reconcile()                                             -> { reattached, finalized, failed }
```

### 4.2 Streaming (server → client, multiplexed over one WS)

```
subscribe { kind: "session-output",  sessionId, fromOffset? }
subscribe { kind: "agent-events",    sessionId, fromSeq? }
subscribe { kind: "terminal-output", terminalId, fromOffset? }

→ chunk { sub, payload (base64 | json), offset|seq }
→ end   { sub, reason }
→ error { sub, message }
```

The web app translates these to the existing browser-facing SSE format so
the frontend doesn't need to change in step with the boundary.

### 4.3 Auth

Each desktop instance generates a bearer token at first launch and stores it
locally. The user pastes it into the web app's "Pair desktop" page (or the
desktop app pushes it via a one-time URL the user clicks). Web stores it
encrypted and sends it on every RPC. Localhost-only binding means the only
attackers in scope are processes on the same machine — token still required
to defeat browser-tab-CSRF and other-user-on-same-host scenarios.

## 5. Migration phases

Each phase is independently shippable. Web app keeps working throughout —
features behind a feature flag flip from "in-process host" to "RPC to
desktop" one at a time.

### Phase 0 — Repo restructure (no behavior change)

- Convert to pnpm workspace.
- `apps/web` (existing Next.js, unchanged).
- `apps/desktop` (new, empty Electron-vite scaffold).
- `packages/host-protocol` (Zod schemas, TS types).
- `packages/host-client` (the typed client web/agent calls into; default
  implementation = current in-process modules; alternative implementation =
  HTTP client to desktop).
- Refactor each Next.js API route to use `host-client` instead of importing
  host modules directly. **No host code moves yet** — just the indirection.
- CI: typecheck + lint both apps, generate protocol types from one source.

**Exit criteria:** every host call in the web app goes through one named
client function. App still works exactly as before.

### Phase 1 — Bootstrap Electron app

- electron-vite + React 19 + TS.
- Main process: Hono (or Fastify) server on `127.0.0.1`, picks free port,
  writes `~/.config/vibe-agent/desktop.json` with port + token.
- Implement `health` and `listRunningSessions` (returns empty).
- Renderer: minimal status page — port, token, "copy to clipboard."
- Packaging skeleton with electron-builder (no auto-update yet).

**Exit criteria:** desktop app installs, launches, web can ping `health`
through `host-client` (HTTP impl) using a manually-pasted token.

### Phase 2 — Port host modules into desktop

Order by independence (low coupling first):

1. **Filesystem** (`browse`, `searchProjectFiles`) — read-only, easy.
2. **Editor** (`openInVSCode`).
3. **Worktree** (`ensureIssueWorktree`, `removeIssueWorktree`).
4. **Diff / PR** (`getIssueDiff`, `createPullRequest`).
5. **Terminal & global terminals** (tmux, log files, streaming).
6. **Session lifecycle** (start/stop session).
7. **Agent runtime** (event bus, store, run registry, reconciler — the
   biggest chunk; do it last).

For each module:

1. Copy code into `apps/desktop/src/host/`.
2. Wire to RPC handlers exposed by the main-process server.
3. Switch the corresponding `host-client` method's HTTP implementation on.
4. Delete the in-process implementation in the web app.
5. Smoke test the corresponding feature end-to-end.

### Phase 3 — Streaming proxy

- Web app's SSE endpoints (`session/stream`, `agent/events`,
  `global-terminal/stream`) open a WS to desktop, subscribe, forward chunks
  to the browser in the existing wire format.
- Reconnect semantics: if desktop WS drops, web returns SSE error event;
  browser reconnects and replays from `seq`/`offset` (already supported).

### Phase 4 — State ownership cleanup

Decide per §10 Q3:

- Option A: leave `tmuxSessionName`, `worktreePath`, `agentNdjsonOffset` in
  Postgres. Desktop reads/writes via the web's existing DB API. Pro: no new
  DB. Con: desktop becomes dependent on the web app's DB connectivity.
- Option B: move host-only fields into a SQLite owned by desktop, keyed by
  sessionId. Web no longer knows them. Pro: clean ownership, web tier can be
  redeployed without touching host state. Con: schema migration, two stores
  to back up.

**Recommendation:** Option B, migrated lazily. Desktop has its own SQLite
file in app-data; on first sight of a sessionId it backfills from web's
Postgres if needed.

### Phase 5 — Reconciliation on desktop boot

- Move `reconcileRunningSessions()` to desktop main-process startup.
- After reconciliation, desktop pushes a snapshot to the web app via WS
  (`reconcile-complete`) so the web tier can refresh UI state.

### Phase 6 — Pairing & auth UX

- Desktop UI: show pairing token + "Open web app" button.
- Web UI: "Settings → Desktop agent" with paste-token form, connection
  status, version mismatch warning.
- Token rotation, multi-machine pairing handled per §10 Q5.

### Phase 7 — Packaging & release

- electron-builder targets: macOS (arm64 + x64 dmg), Windows (nsis),
  Linux (AppImage, deb).
- Code-signing config (placeholders if certs not yet available).
- Auto-update via `electron-updater` from a static URL (S3 or GitHub
  Releases).

### Phase 8 — Cleanup

- Delete legacy in-process host code in `apps/web`.
- Remove host-related DB columns if Phase 4 went with Option B.
- Update `CLAUDE.md`, `docs/FOLDER_STRUCTURE.md`, `docs/API_ARCHITECTURE.md`.

## 6. Risks

1. **Streaming latency / dropped WS.** Today everything is in one process —
   tail → SSE is microseconds. Now it's tail (desktop) → WS → web → SSE →
   browser. Heartbeats and reconnect already exist, but mid-token chunks of
   terminal output need to be delivered in order. Use one WS per page, not
   per stream, with sub-IDs.
2. **Background sessions when desktop quits.** tmux survives, but the
   event bus + ndjson tail does not — events written between quit and next
   launch are persisted as bytes in the NDJSON file, replayed on
   reconcile. Need to be sure web shows "agent disconnected" not "agent
   stopped" during this window. (See §10 Q4.)
3. **Multi-user web app + per-user desktop.** Today `global-terminals` are
   keyed by `userId`. With desktop apps, each desktop is one user. Need to
   make sure the web app routes RPCs to the right desktop. (See §10 Q5.)
4. **Long-lived RPC vs. one-shot RPC.** `sendAgentMessage` returns
   immediately and events arrive over the stream channel. But
   `createPullRequest` can take 10s+. Need RPC timeouts that distinguish
   "still working" from "desktop hung."
5. **Schema drift.** `host-protocol` is the contract. Bump a version on
   every breaking change; web shows an "update desktop" banner if versions
   don't match.

## 7. What does NOT move

- All UI / UX in `src/components/` and `src/app/` stays.
- All business-logic services that don't touch host (issues CRUD, comments,
  projects metadata, agent-config CRUD, auth) stay in Next.js.
- Postgres + Drizzle stay (web still owns the source-of-truth DB).
- `xterm.js` stays in the browser.

## 8. What lives in the desktop renderer (React UI)

The Electron renderer is **not** a copy of the web UI. It's a small control
panel:

- Pairing & connection status.
- List of active sessions (read-only, from `listRunningSessions`).
- Recent logs / errors.
- Settings: claude CLI path, default shell, allowed project roots.
- "Quit" / "Restart desktop agent" controls.

Anything a developer would do in the web app stays in the web app.

## 9. Open questions

These need answers before Phase 0 starts. (Some can be revisited later, but
they affect Phase 0/1 design.)

1. **Topology.** Single-user local app (one desktop, one web tier, both on
   the user's machine) — or hosted multi-user web (`vibe-agent.example.com`)
   with each user running their own desktop locally? This drives auth,
   pairing, and whether the web tier can ever be on a different machine
   from the host.
2. **Browser ↔ desktop direct streaming.** Should the browser connect
   directly to the desktop's WS for terminal output (low latency, simpler
   wire) or always go through the web tier (uniform origin, easier auth,
   one extra hop)? Default plan is "through web tier" — confirm.
3. **Host state storage.** Postgres-only (Option A in §5 Phase 4) or
   desktop-local SQLite (Option B)? Recommendation: B.
4. **Background lifecycle.** When the desktop app quits, do we (a) leave
   tmux running and resume on next launch, (b) kill everything, (c) prompt
   the user? Recommendation: (a), matches today's behavior.
5. **Multiple desktops per user / multiple users per desktop.** Can a user
   pair two machines? Can two users share one desktop? Does the web tier
   pick one based on `projectId.repoPath`'s host? This shapes the data
   model for the pairing.
6. **Remote SSH support.** `projects.vscodeSshHost` exists. Will the
   desktop agent run on the user's local box and SSH to a remote host for
   git/claude? Or do we ship the desktop binary onto the remote? V1 scope?
7. **Auth model.** Does the web app already authenticate users
   (`bcryptjs`/`jose` are in deps)? Should desktop pairing be a per-user
   credential, or a per-machine credential not tied to a user?
8. **Repo layout.** OK to convert this single-package repo to a pnpm
   workspace with `apps/web`, `apps/desktop`, `packages/host-protocol`,
   `packages/host-client`? Alternative is a separate `vibe-agent-desktop`
   repo with the protocol vendored.
9. **Claude credentials.** Desktop runs `claude` from the user's `$PATH`
   and inherits their existing claude login (interactive `claude login`).
   Confirm — or do we want our own credential management?
10. **MVP feature set.** Which feature should land first, end-to-end, on
    the desktop boundary? Suggest: filesystem browse + worktree (lowest
    risk, highest visibility). Or: agent runtime (highest value, highest
    risk).
11. **In-flight cutover.** During Phase 2's gradual port, do we need to
    support a "half-and-half" mode (some routes RPC, others in-process) for
    weeks, or can we cut over per-feature behind a flag and not worry about
    long-term coexistence?
12. **Telemetry / crash reporting.** Sentry / OTel on desktop? Where do
    crash dumps go?
