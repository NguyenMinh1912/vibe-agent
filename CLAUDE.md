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

# Bitbucket Cloud PRs (optional; host-wide fallback, used when a project's
# origin is bitbucket.org AND neither a per-project token (project
# settings → Integrations) nor git's HTTPS credential helper has a secret).
BITBUCKET_ACCESS_TOKEN=...          # workspace/repo access token (Bearer), preferred
BITBUCKET_USERNAME=...              # account/workspace user (Basic), with:
BITBUCKET_APP_PASSWORD=...          # app password (Pull requests: Write scope)

# Encrypts secrets at rest (per-project Bitbucket token, CI/CD SSH creds)
# with AES-256-GCM. Base64-encoded 32-byte key: `openssl rand -base64 32`.
VIBE_CICD_SECRET_KEY=...
```

Worktree paths are derived from each project's own `repoPath` (configured
in project settings), placed in a sibling directory `<repoPath>.worktrees/`.

### Git providers (PRs) — VIBE-304

Pull-request operations (create / read / list / merge) are
provider-neutral. The provider is **auto-detected from the project's
`origin` remote** by `parseRemoteUrl` and dispatched through the shared
`@vibe/scm` package + the web `src/server/scm/` layer (`resolveProvider`):

- **GitHub** (`github.com`) — via the `gh` CLI, using the server's
  `gh auth login` credentials. Unchanged.
- **Bitbucket Cloud** (`bitbucket.org`) — via a hand-rolled REST API 2.0
  client in `@vibe/scm` (no third-party SDK/CLI). REST credentials are
  resolved in priority order: (1) a **per-project token** stored
  in project settings (VIBE-308), (2) the project's own HTTPS git
  credential (`git credential fill`), (3) the `BITBUCKET_*` env vars
  above. The per-project token (encrypted at rest with
  `VIBE_CICD_SECRET_KEY`, cipher/nonce columns on `projects`, decrypted by
  `getProjectBitbucketToken`) is what lets an **SSH `origin`** drive PR
  operations — the REST API itself is transport-agnostic, but an SSH
  remote has no HTTPS push credential to borrow, so without a token it
  still produces an actionable error.

  The per-project token authenticates one of two ways, mirroring the env
  matrix (VIBE-310). A **username/email** stored alongside it (plaintext
  `bitbucket_username` column, `getProjectBitbucketUsername`) switches REST
  auth to **Basic** (`username:token`); this is mandatory for the
  credentials Atlassian now issues — an **API token** (username = account
  email; app passwords are deprecated) or a legacy **app password**. With
  no username the token is sent as a **Bearer** token, which only works for
  a workspace/project/repository **Access Token**. Sending an API token as
  Bearer is exactly what triggers Bitbucket's `401 … Token is invalid …
  not supported for this endpoint`. Bitbucket Server/Data Center is out of
  scope.

`git push` is provider-agnostic and runs before the provider's
`createPullRequest`.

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

### Coding-agent runtime — `sdk` vs `cli` (VIBE-243)

Each agent has a `runtime` column (`agents.runtime`, enum `agent_runtime` =
`"sdk" | "cli"`, default `"sdk"`). It's snapshotted onto the session at
creation (`sessions.agent_runtime`) so editing the agent never mutates a
running session. Both runtimes are dispatched through the
`CodingAgentRuntime` registry (`@vibe/host-protocol` interface; in-process
impls under `apps/web/src/server/host/runtime/`).

- **`sdk`** — the headless Agent SDK loop described above. Unchanged.
- **`cli`** — the **interactive `claude` TUI runs as the session's PTY**
  (not `claude -p`, not the SDK). `startSession` builds the invocation in
  `cli-launch.ts` (`--session-id <uuid>`, `--model`, `--permission-mode`
  from the execution mode, optional `--append-system-prompt`, inline
  `--mcp-config` JSON) and launches it via `startSessionProcess` with the
  provider's `CLAUDE_CONFIG_DIR` passed through the new `env` field on
  `processStart`. The user sees and drives it in the browser terminal;
  keystrokes and PTY resize flow over the existing WS actions.

CLI event reconstruction (no hooks): a tailer reads claude's session JSONL
— located deterministically at
`${CLAUDE_CONFIG_DIR:-~/.claude}/projects/<cwd-with-non-alnum→->/<session-id>.jsonl`
— and maps `assistant`/`user` lines to the normal event store (which extracts
`currentTask` from `TodoWrite`). Run status derives from the assistant
`stop_reason` (`running` mid-turn, `succeeded` on `end_turn` — the same
terminal status the SDK runtime reports, VIBE-253) via shared
`deriveCliStatus`/`finalizeCliTurn` in `agent/cli-finalize.ts`. On each
`end_turn` it runs the same best-effort finalisation the SDK runner does per
run: posts the agent's final message as an issue comment, auto-commits
worktree changes (shared `agent/auto-commit.ts`, routed to the session's host
via `getHostClientForSession`), and bumps an `in_progress` issue to
`in_review` (VIBE-246).

The tailer runs wherever the PTY lives, dispatched through the
`HostClient.startCliTranscriptTail`/`stopCliTranscriptTail` methods:
- **in-process** (`cli-transcript.ts`): the web tails the local file and
  finalises inline as it sees each `succeeded` (turn-end) transition.
- **paired host** (`apps/host/src/agent/cli-tailer.ts`): the host tails the
  file and appends each line to its `agent_events` + `event_outbox`; the
  outbox relay ships them to `/agent-events/ingest`, which reconstructs run
  status and finalises there (`ingest.ts`). No `run_status` flows over this
  channel — turn lifecycle is derived from the relayed transcript events.
