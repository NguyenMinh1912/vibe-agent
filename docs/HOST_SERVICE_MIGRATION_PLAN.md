# Host Service Migration Plan

> **Status:** Draft. Open questions in §9 must be resolved before Phase 0.

## 1. Goal

Pull every host-touching responsibility out of the Next.js web app and into
a **separate long-running server-side service** ("host service"). The two
services deploy and restart independently so:

- Redeploying the web app **does not** kill or restart agent sessions,
  tmux, or claude processes.
- The host service is responsible for keeping host-side state alive across
  web-app deploys.
- Both services run server-side in the same trusted environment (same host
  or same private network). **No per-user installation, no Electron, no
  pairing flow.**

## 2. Today: what's "host-side" in the Next.js codebase

These modules must move (or be replaced by remote calls).

| Concern                         | Files (in `src/`)                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Worktrees                       | `server/sessions/worktree.ts`                                                                             |
| tmux / PTY                      | `server/sessions/tmux.ts`, `server/terminal/global-terminal.ts`                                           |
| Claude agent runtime            | `server/sessions/agent/{process-launcher,runner,event-bus,event-store,run-registry,reconciler,index}.ts`  |
| Filesystem                      | `server/filesystem/{browse,search-project-files}.ts`                                                      |
| Git / PR                        | `server/issues/{diff,pr}.ts`                                                                              |
| Editor                          | `server/editor.ts`                                                                                        |
| Streaming endpoints             | `app/api/v1/sessions/[id]/stream`, `.../agent/events`, `app/api/v1/global-terminal/[id]/stream`           |
| Input endpoints                 | `app/api/v1/sessions/[id]/input`, `app/api/v1/global-terminal/[id]/input`, `.../agent/messages`           |
| Lifecycle endpoints             | `app/api/v1/issues/[id]/{open-editor,open-terminal,pr,diff,cleanup}`, `.../sessions/...`                  |
| Schema fields w/ host semantics | `projects.{repoPath,previewScript,vscodeSshHost}`, `sessions.{worktreePath,branchName,tmuxSessionName,agentTmuxSessionName,agentNdjsonOffset,agentClaudeSessionId}`, `global_terminals.{cwd,tmuxName}` |

In-memory singletons that need a new home (in the host service process):

- `RunRegistry` — active agent runs by sessionId
- `AgentEventBus` — event subscriptions per sessionId
- `AgentEventStore` — per-session write queue + DB broadcast
- `terminals` map in `global-terminal.ts`

## 3. Target architecture

```
┌──────────┐   HTTP    ┌──────────┐  HTTP+WS    ┌────────────────┐
│ Browser  │ ────────▶ │ Web Next │ ──────────▶ │  Host Service  │
│ (xterm)  │ ◀──SSE─── │  (app)   │ ◀──events── │ (Node + tmux)  │
└──────────┘           └──────────┘             └────────────────┘
                            │                          │
                            ▼                          ▼
                       ┌──────────┐              ┌────────────┐
                       │ Postgres │              │ tmux + git │
                       │ (shared) │              │ + claude   │
                       └──────────┘              │ + worktrees│
                                                 │ + /tmp logs│
                                                 └────────────┘
```

- **Web app:** UI + business logic. Calls host service via HTTP for
  actions; opens a multiplexed WS for streaming. Never spawns a process,
  never reads a file off disk.
- **Host service:** Long-lived Node.js TypeScript service. Owns tmux,
  agent runtime, filesystem, git/PR, editor. Single instance per
  deployment (not horizontally scalable — see §9 Q8 for "multi-host
  expansion later").
- **Postgres:** Shared. Both services read/write. (Phase 4 may carve out
  host-only state into a host-local SQLite — optional.)

The web app and the host service are **independent processes / containers
/ systemd units**. Either can restart without taking the other down.

### 3.1 Where it runs

Three viable topologies, pick one in §9 Q1:

- **Host-native + Docker web:** host service runs as a systemd unit
  (or pm2 process) directly on the box. Web app runs in Docker. They talk
  over loopback.
- **Both in Docker (compose):** host service container has the right
  toolchain (tmux, git, gh, claude) and bind-mounts the projects directory
  + claude config + git config. Web app is its own container.
- **Both on host:** systemd units for each. Simplest local-dev story.

In all three, the only requirement is that both processes have access to
Postgres and that the web app can reach the host service over HTTP+WS.

## 4. Boundary contract

A new package `packages/host-protocol` defines the RPC surface as Zod
schemas + TS types, consumed by both apps.

### 4.1 RPC methods (request/response over HTTP)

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
health()                                                -> { ok, version }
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
→ reconcile-complete { sessions: [...] }   (broadcast on host boot)
```

The web app translates these to the existing browser-facing SSE format so
the frontend doesn't need to change in step with the boundary.

### 4.3 Auth

Per-host bearer token (`VIBE_HOST_KEY`) minted in the web app's `/hosts`
UI. Both the WS dial and the outbox POSTs authenticate with the same
key; the web looks up the host by SHA-256(`VIBE_HOST_KEY`). This is
server-to-server — no per-user pairing.

### 4.4 Versioning

`host-protocol` carries a semver. Host service rejects clients with a
major-version mismatch and returns `426 Upgrade Required`. Web app shows
a banner if it sees this.

## 5. No-downtime story

The whole point of this refactor.

### Web app restart
- tmux sessions: untouched.
- Active claude processes: untouched.
- Browser SSE: dropped. Client reconnects when web is back; replays from
  `seq` / `offset` (already supported today).
- Host-service event bus: keeps writing to NDJSON + Postgres; just no
  WS subscribers for the duration. On reconnect, web re-opens WS and
  re-subscribes.

### Host service restart
- tmux sessions: survive (cross-process by design).
- Claude processes: survive (running inside tmux).
- NDJSON files on disk: survive. Tail processes are restarted by the
  reconciler.
- In-memory event bus + run registry: rebuilt on boot via the reconciler.
- Browser may see a short pause; SSE replay covers the gap.

### Both restart
Same as host-service restart from the user's view.

### Reconciler is the load-bearing piece
`reconcileRunningSessions()` already exists. Its job becomes more
important: on every boot of the host service, it must

1. List sessionIds with `agentRunStatus='running'` in Postgres.
2. Verify tmux session is alive; mark dead ones as failed.
3. Reattach NDJSON tail processes from last persisted offset.
4. Push `reconcile-complete { sessions: [...] }` over WS to any connected
   web instance.

Phase 5 hardens this.

## 6. Migration phases

Each phase is independently shippable. The web app keeps working
throughout — features behind a feature flag flip from "in-process host"
to "RPC to host service" one at a time.

### Phase 0 — Repo restructure (no behavior change)

- Convert to pnpm workspace.
- `apps/web` (existing Next.js, unchanged).
- `apps/host` (empty Node service skeleton).
- `packages/host-protocol` (Zod schemas + TS types).
- `packages/host-client` with two implementations:
  - `in-process`: imports the existing modules directly (current
    behavior).
  - `http`: makes HTTP requests to the host service.
  Selected by env var.
- Refactor each Next.js API route to call `host-client` instead of
  importing host modules directly. **No host code moves yet** — this is
  pure indirection.
- CI: typecheck + lint both apps.

**Exit criteria:** every host call in the web app goes through one named
`host-client` method. App still works exactly as before.

### Phase 1 — Bootstrap host service

- Hono / Fastify on a private port.
- Bearer-token auth middleware.
- Implement `health` and `listRunningSessions` (returns `[]` for now).
- Dockerfile for the service.
- docker-compose.dev.yml: add `host` service.
- Optional: example systemd unit in `scripts/`.

**Exit criteria:** with `HOST_SERVICE_URL` set, the web app's `host-client`
can ping the host service over HTTP, get `{ ok: true }`.

### Phase 2 — Port host modules

Order: low-coupling first.

1. **Filesystem** (`browse`, `searchProjectFiles`) — read-only, easy.
2. **Editor** (`openInVSCode`).
3. **Worktree** (`ensureIssueWorktree`, `removeIssueWorktree`).
4. **Diff / PR** (`getIssueDiff`, `createPullRequest`).
5. **Global terminals** (tmux, log files, streaming).
6. **Session lifecycle** (start/stop session).
7. **Agent runtime** (event bus, store, run registry, reconciler — biggest
   chunk; do last).

For each module:

1. Copy code into `apps/host/src/`.
2. Wire to RPC handlers in the host service.
3. Switch the per-method `host-client` flag from `in-process` to `http`.
4. Delete the in-process implementation in `apps/web`.
5. Smoke test the corresponding feature end-to-end.

### Phase 3 — Streaming proxy

- Web app's SSE endpoints (`session/stream`, `agent/events`,
  `global-terminal/stream`) open one WS per browser tab to the host
  service, subscribe per stream-kind, forward chunks to the browser in
  the existing wire format.
- Reconnect semantics unchanged: SSE error → browser reconnects → web
  re-subscribes with `fromSeq` / `fromOffset`.

### Phase 4 — State ownership cleanup (optional)

Two options for host-only fields (`tmuxSessionName`, `worktreePath`,
`agentNdjsonOffset`, `agentClaudeSessionId`, `tmuxName`):

- **A — keep in Postgres.** Host service reads/writes them. Pro: one DB,
  no migration. Con: web app's schema still mentions host details.
- **B — host-local SQLite.** Move host-only columns to a SQLite file
  managed by the host service, keyed by sessionId. Web no longer sees
  them. Pro: clean ownership. Con: schema migration + two stores to back
  up.

**Recommendation:** **A for v1.** The deploy-decoupling goal doesn't
require splitting the DB; defer Option B to "future cleanup."

### Phase 5 — Hardened reconciliation

- Reconciler runs on every host-service boot.
- Emits `reconcile-complete` over WS so connected web instances can
  invalidate caches.
- Add structured logging + a test that kills tmux mid-run and verifies
  the reconciler marks the session failed.

### Phase 6 — Deployment & ops

- Document deploy order: host service is long-lived, restart rarely; web
  app restarts freely.
- Web app health check: ping host `/health` at startup; show a banner
  (don't refuse to start) if unreachable.
- Logs: structured JSON to stdout; namespace `host-service.*`.
- Metrics (later): tmux session count, active agent runs, WS subscriber
  count.

### Phase 7 — Cleanup

- Delete legacy in-process host code in `apps/web`.
- Update `CLAUDE.md`, `docs/FOLDER_STRUCTURE.md`, `docs/API_ARCHITECTURE.md`
  to describe the boundary.

## 7. Risks

1. **Reconciler bugs amplify.** If reconcile doesn't reattach a session
   correctly, the user sees a "dead" session even though tmux is still
   running. Add tests; treat reconciler as load-bearing.
2. **Streaming proxy latency.** One extra hop. Sub-millisecond on the
   same box; noticeable across a network. Single WS per browser tab,
   multiplexed by sub-id — not one WS per stream.
3. **Schema drift.** `host-protocol` is the contract. Bump major on
   breaking changes; host service rejects mismatched clients.
4. **Long-running RPCs.** `createPullRequest`, large `getIssueDiff` can
   take 10s+. Per-method timeouts must distinguish "still working" from
   "host hung."
5. **Shared Postgres write contention.** Both services writing to
   `session_agent_events` could conflict. Today's per-session write queue
   already serializes; ensure only the host service writes those rows.

## 8. What stays where

- **Web app:** UI, business logic, auth, projects/issues/comments CRUD,
  agent-config CRUD, MCP-config CRUD, all of `src/components`/`src/app`.
- **Host service:** tmux, claude, git CLI, gh CLI, filesystem, NDJSON
  storage, terminal logs, event bus, run registry, reconciler.
- **Postgres:** shared.
- **xterm.js:** stays in the browser.

## 9. Open questions

1. **Deploy topology.** Both in Docker (compose), or host service on the
   host + web in Docker? Or both via systemd? This shapes the Phase 1
   `Dockerfile` / unit-file work.
2. **State split (Phase 4).** Option A (stay in Postgres) or Option B
   (carve out host-local SQLite)? Default: A.
3. **Repo layout.** OK to convert this single-package repo into a pnpm
   workspace (`apps/web`, `apps/host`, `packages/host-protocol`,
   `packages/host-client`)? Alternative: separate `vibe-agent-host` repo
   with the protocol vendored or published.
4. **Auth.** Shared bearer token in env is fine for an internal service
   that binds to loopback / private network, right? No mTLS, no per-user
   JWT?
5. **Reconciler push channel.** When host service finishes reconcile,
   push to web via the same WS the web opens, or via a webhook the web
   exposes? Default: same WS, web opens it on boot.
6. **Process supervisor.** pm2, systemd, or just Docker
   `restart: unless-stopped`? Drives the logging story (stdout vs.
   journald vs. pm2 logs).
7. **MVP order.** Filesystem-first (lowest risk) or agent-first (highest
   value)? Default: filesystem-first per Phase 2.
8. **Multi-host expansion.** Future-proof for multiple host services
   (e.g., one per "machine pool" or per "user") later? Or assume one host
   service forever? Default: one for now, design protocol so adding
   `hostId` later is non-breaking.
