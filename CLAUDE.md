# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**vibe-agent** is a Linear-style task management system with deep Claude Code integration. Each issue can spawn one or more Claude Code sessions backed by isolated git worktrees. Users can view and interact with those sessions live in a browser-based terminal.

## Tech Stack

- **Frontend/Backend:** Next.js (App Router), shadcn/ui, Tailwind CSS
- **Database:** PostgreSQL via Drizzle ORM
- **Terminal emulation:** xterm.js (browser terminal for Claude Code sessions)
- **Real-time:** Server-Sent Events or WebSockets for session I/O streaming
- **Process management:** Node.js child_process / pty (node-pty) to spawn Claude Code CLI

## Commands

```bash
# Install dependencies
pnpm install

# Run dev server
pnpm dev

# Build
pnpm build

# Database migrations
pnpm db:generate   # generate Drizzle migration from schema changes
pnpm db:migrate    # apply migrations
pnpm db:studio     # open Drizzle Studio

# Lint / type-check
pnpm lint
pnpm typecheck
```

## Architecture

### Core Domain Model

```
Project → Issues → GitWorktree (one per issue)
                 → Sessions (share the issue's worktree)
                      └── ClaudeCodeProcess (PTY process)
```

- **Project:** top-level container (like a Linear team/project)
- **Issue:** work item with title, description, status, priority. Each issue owns one git worktree on a single branch.
- **Session:** a Claude Code invocation tied to an issue. Sessions for the same issue all share that issue's worktree and branch.

### Key Architectural Decisions

**One worktree per issue:** When the first session starts (or the user clicks "Open in VS Code") the server runs `git worktree add <path> -b <branch>` under the target repo. Subsequent sessions for the same issue reuse the same checkout. The worktree is torn down with `git worktree remove` when the issue is deleted, not when an individual session stops.

**PTY streaming:** Sessions use `node-pty` to spawn `claude` (or `claude-code`) as a pseudo-terminal process. I/O is streamed to the browser via WebSocket or SSE. The browser renders it with `xterm.js`.

**Session multiplexing:** Multiple concurrent sessions per issue are supported. They all run inside the same worktree but each gets its own `node-pty` handle in the ProcessHost, so concurrent edits are visible to all sessions on the filesystem.

### Directory Layout

This is a **pnpm workspace** with two apps:

- `apps/web` — the Next.js app (UI, API routes, business logic).
- `apps/host` — a long-running Node.js service that owns every host-side
  operation (ProcessHost / node-pty, claude CLI, git worktrees,
  filesystem, PR creation).
  Currently a skeleton with `/health`; modules are still in `apps/web`
  and routes call them through the in-process `HostClient` at
  `apps/web/src/server/host/`. The plan to fully extract them lives in
  [`docs/HOST_SERVICE_MIGRATION_PLAN.md`](./docs/HOST_SERVICE_MIGRATION_PLAN.md).

The full folder-structure rules for `apps/web` (what goes where, naming
conventions, import aliases, when to use `src/server/` vs `src/lib/`)
live in [`docs/FOLDER_STRUCTURE.md`](./docs/FOLDER_STRUCTURE.md). Read it
before creating new files or directories.

**API routes** follow the rules in
[`docs/API_ARCHITECTURE.md`](./docs/API_ARCHITECTURE.md) — response envelope,
error codes, Zod validation, auth guards. Read it before adding a handler.
Routes that touch host-side concerns (filesystem, worktree, ProcessHost,
claude, git/gh, editor) MUST go through `getHostClient()` in
`@/server/host`, never importing the underlying modules directly.

High-level map:

```
apps/
  web/          # Next.js app
    src/
      app/          # App Router — routes, layouts, API handlers
      components/   # ui/, layout/, features/
      lib/          # Runtime-agnostic utilities (db, validations, utils)
      server/       # Server-only modules
        host/         # HostClient interface + in-process impl (boundary
                      # to the future apps/host service)
      hooks/, types/, config/
    drizzle/        # Generated migration files
    drizzle.config.ts
  host/         # (skeleton) future host service; Hono + /health today
```

### Database Schema (key tables)

- `projects` — id, name, repo_path (absolute path to the git repo being worked on)
- `issues` — id, project_id, title, description, status, priority, created_at
- `sessions` — id, issue_id, worktree_path, branch_name, status (pending/running/stopped/done), created_at
- `session_logs` — id, session_id, data (terminal chunk), timestamp — for persisting replay

### Session Lifecycle

1. User clicks "New Session" on an issue
2. API creates a `sessions` row and ensures the issue's worktree exists (calls `git worktree add` only on first use)
3. API spawns Claude Code via `node-pty`, stores PID in memory (SessionManager)
4. Browser opens the issue detail page → WebSocket connects to `/api/sessions/[id]/stream`
5. Server pipes PTY output to WS; browser input is written back to PTY stdin
6. On disconnect the PTY keeps running; reconnect replays recent `session_logs`
7. User can stop/delete a session → kills its PTY (the issue's worktree stays put for sibling sessions). Deleting the issue removes the worktree.

### Environment Variables

```
DATABASE_URL=postgresql://...

# Encrypts secrets at rest (CI/CD SSH creds) with AES-256-GCM.
# Base64-encoded 32-byte key: `openssl rand -base64 32`.
VIBE_CICD_SECRET_KEY=...
```

Worktree paths are derived from each project's own `repoPath` (configured
in project settings), placed in a sibling directory `<repoPath>.worktrees/`.

### Git providers (PRs) — VIBE-304 / VIBE-316

Pull-request operations (create / read / list / merge) go through a
**provider-neutral abstraction** so new providers can be added without
touching call sites. The provider is **auto-detected from the project's
`origin` remote** by `parseRemoteUrl` and dispatched through the shared
`@vibe/scm` package + the web `src/server/scm/` layer (`resolveProvider`):

- **GitHub** (`github.com`) — via the `gh` CLI, using the server's
  `gh auth login` credentials. The only provider currently implemented.

`git push` is provider-agnostic and runs before the provider's
`createPullRequest`.

The abstraction (kept deliberately for future integrations, VIBE-316):

- `@vibe/scm` — `ScmProvider` union, `ParsedRemote`, `ScmPullRequest` and
  the other provider-neutral types/errors, plus `parseRemoteUrl` (the
  `HOSTS` table is the host → provider registry).
- web `src/server/scm/` — the `GitProvider` interface and `resolveProvider`
  dispatch, with `github.ts` as the concrete implementation.

To add a provider: add it to the `ScmProvider` union and the `HOSTS`
table in `@vibe/scm`, create a `src/server/scm/<provider>.ts` factory
implementing `GitProvider`, and add a dispatch branch in `resolveProvider`.

The Bitbucket Cloud integration that previously lived here (REST client,
per-project Access Token, `BITBUCKET_ACCESS_TOKEN`, the `projects`
cipher/nonce columns) was removed in VIBE-316. The git abstraction it ran
on was kept intact.

### Running the host agent in dev

The host runs in-process by default — `pnpm dev` is the simplest setup
and needs no extra env. To run a separate host process:

```bash
# 1. In the web UI, go to /hosts and click "Add host" to mint a
#    `VIBE_HOST_KEY` for the host you're about to start. Copy the
#    plaintext (shown once).
# 2. Drop the key into apps/host/.env (the example file is copied
#    on first run if .env is missing).
# 3. Start each side in its own terminal:
pnpm host:dev   # Terminal 1
pnpm dev        # Terminal 2

# Verify the link: the host's logs show `[host-agent] connected`,
# and:
curl 'http://localhost:3000/api/v1/host-status?hostId=<host-id-from-/hosts>'
```

The host dials the web app over WS (`/api/v1/host-agent`) and posts
agent events back to `/api/v1/internal/agent-events/ingest`. Both use
the same `VIBE_HOST_KEY`. There is no inbound HTTP boundary on the
host side.

### Agent runtime — VIBE-178

Agent sessions run the Claude Agent SDK in-process inside whichever
node process owns the runtime (`apps/host` when paired, `apps/web`
otherwise). No tmux, no temp files, no `claude -p` subprocess.

Lifecycle: the SDK loop dies with the owning process. The web
reconciler marks any session still flagged "running" at startup as
failed — there's nothing to reattach to.

The `VIBE_AGENT_RUNTIME` env var still exists but has no effect; the
legacy CLI launcher has been deleted (Phase 4b). Rolling back is
`git revert` of the deletion commit.

Auth for the SDK runtime matches the CLI's auth matrix because the SDK
still execs the `claude` binary internally:

- Claude Pro/Max OAuth via `claude login` (or `CLAUDE_CODE_OAUTH_TOKEN`)
- `ANTHROPIC_API_KEY` (BYO)
- AWS Bedrock (`CLAUDE_CODE_USE_BEDROCK=1` + AWS creds)
- Google Vertex (`CLAUDE_CODE_USE_VERTEX=1` + ADC)
- Anthropic-shape gateways (`ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`)

Per-session credential overrides flow through the optional
`credentialEnv` field on `AgentLaunchRequest` (a `Record<string, string
| null>` merged on top of the host's `process.env`; `null` deletes a
key). The legacy CLI runner ignores it.

To spike the SDK against a real worktree:

```bash
pnpm --filter vibe-agent sdk-spike "summarize this repo"
```

### Coding-agent runtime — `sdk` vs interactive CLIs (VIBE-243 / VIBE-374)

Each agent has a `runtime` column (`agents.runtime`, enum `agent_runtime` =
`"sdk" | "cli" | "codex"`, default `"sdk"`). It's snapshotted onto the session
at creation (`sessions.agent_runtime`) so editing the agent never mutates a
running session. Both runtimes are dispatched through the
`CodingAgentRuntime` registry (`@vibe/host-protocol` interface; in-process
impls under `apps/web/src/server/host/runtime/`).

- **`sdk`** — the headless Agent SDK loop described above. Unchanged.
- **`cli`** (claude) / **`codex`** — an **interactive CLI TUI runs as the
  session's PTY** (not `claude -p`, not the SDK). The user sees and drives it
  in the browser terminal; keystrokes and PTY resize flow over the existing
  WS actions.

#### Interactive-CLI abstraction — `@vibe/cli-agents` (VIBE-374)

Everything CLI-specific lives behind one pure interface, the
`InteractiveCliAdapter` in **`packages/cli-agents`** (`@vibe/cli-agents`) —
importable by both `apps/web` (the engine) and `apps/host` (the paired-host
tailer). Adding a new coding CLI = **one adapter file + one `agent_runtime`
enum value + one `register()` call** in `registry.ts`. The adapter owns:

- `buildLaunch(args)` / `buildResume(args)` → the PTY command + env (+ a spec
  of files/dirs the engine seeds; the package itself does no fs).
- `locateTranscript(coords)` → a `TranscriptLocator`: a concrete `file`
  (claude) or a `newest-in-dir` directory to watch (codex).
- `parseLine(raw)` → the engine-neutral pieces of one transcript line: a
  timeline `event`, a turn `status` (running/succeeded), the `turnText` that
  line contributes to the turn-end comment, an auto `title`, and/or the CLI's
  own discovered `agentSessionId`.

The **engine is agent-neutral** and web-side: the transcript watcher
(`cli-transcript.ts`), the turn-comment accumulator + finalise pipeline
(`agent/cli-finalize.ts`, `recordTurn`/`takeCliTurnComment`), and the launch
dispatch (`session.service.ts`) all resolve the adapter via
`getCliAdapter(runtime)` and call only the interface. Finalisation (post the
agent's final message as a comment, auto-commit via `agent/auto-commit.ts`,
bump `in_progress`→`in_review`, VIBE-246/253) is shared across all CLIs.

- **`cli` (claude)** — `claude --session-id <uuid> --model --permission-mode`
  (from the execution mode) + optional `--append-system-prompt` + inline
  `--mcp-config` JSON, with the provider's `CLAUDE_CONFIG_DIR`. Transcript is
  the deterministic file
  `${CLAUDE_CONFIG_DIR:-~/.claude}/projects/<cwd-non-alnum→->/<session-id>.jsonl`;
  status derives from the assistant `stop_reason` (`end_turn`→succeeded).
- **`codex`** — `codex -m <model> -s <sandbox> -a <approval>` (sandbox/approval
  mapped from the execution mode: plan→`read-only`/`on-request`,
  execute→`workspace-write`/`on-request`, ask→`read-only`/`untrusted`), the
  vibe MCP server wired via `-c mcp_servers.vibe.url=… -c
  mcp_servers.vibe.bearer_token_env_var=VIBE_MCP_TOKEN` (codex HTTP MCP only
  carries a bearer token, no `X-Vibe-Session-Id` → session-aware vibe tools are
  out of scope for codex). Codex has no system-prompt flag, so the system
  prompt is prepended to the opening prompt. Auth: each session gets an
  **isolated `CODEX_HOME`** (`~/.vibe-agent/codex-home/<sessionId>`) seeded by
  copying `auth.json`/`config.toml` from the provider's base codex home
  (`ai_providers.codex_home`, or `~/.codex`); that isolation means the
  session's `sessions/` tree holds exactly one rollout, so the locator watches
  it for the newest `rollout-*.jsonl`. Status/turn-end come from the
  `event_msg` `task_started`/`task_complete` markers (the latter's
  `last_agent_message` is the comment text); messages come from `user_message`
  /`agent_message`; the session id from `session_meta.payload.id` (for
  resume). Binaries: `CLAUDE_BIN` / `CODEX_BIN` override the resolved
  executable. Codex's `CODEX_HOME` seed (mkdir + copy `auth.json`/`config.toml`)
  is applied on whichever host owns the PTY — it rides along the
  `process.start` request (`ProcessStartRequest.seed`/`files`) so a paired
  host seeds the dir on its own filesystem (VIBE-376). Paired-host codex is
  supported.

The tailer runs wherever the PTY lives, dispatched through the
`HostClient.startCliTranscriptTail`/`stopCliTranscriptTail` methods (the
request carries `runtime` + a transcript locator: `agentSessionId`, `cwd`,
`stateDir`, `configDir`):
- **in-process** (`cli-transcript.ts`): the web tails the local file (or
  newest rollout) and finalises inline as it sees each `succeeded` (turn-end)
  transition, via `adapter.parseLine`.
- **paired host** (`apps/host/src/agent/cli-tailer.ts`): the host tails the
  file and appends each parsed timeline event to its `agent_events` +
  `event_outbox`; the outbox relay ships them to `/agent-events/ingest`, which
  re-derives run status (`adapter.parseLine`) and finalises there
  (`ingest.ts`). No `run_status` flows over this channel — turn lifecycle is
  derived from the relayed transcript events. For CLIs whose status / final
  text / discovered session id ride on a transcript line carrying no timeline
  event (codex `task_started`/`task_complete`/`session_meta`), the host relays
  a synthetic `cli-turn` marker so the ingest can finalise the turn the same
  way (VIBE-376); claude's status rides on its assistant event line, so it
  needs no marker.
