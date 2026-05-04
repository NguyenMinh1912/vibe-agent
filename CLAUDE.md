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

**Session multiplexing:** Multiple concurrent sessions per issue are supported. They all run inside the same worktree but each gets its own tmux session/PTY, so concurrent edits are visible to all sessions on the filesystem.

### Directory Layout

This is a **pnpm workspace** with two apps:

- `apps/web` — the Next.js app (UI, API routes, business logic).
- `apps/host` — a long-running Node.js service that owns every host-side
  operation (tmux, claude CLI, git worktrees, filesystem, PR creation).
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
Routes that touch host-side concerns (filesystem, worktree, tmux, claude,
git/gh, editor) MUST go through `getHostClient()` in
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

# Optional, Phase 1+. When set, host-touching calls cross to the separate
# host service over HTTP instead of running in-process.
HOST_SERVICE_URL=http://127.0.0.1:4000
HOST_SERVICE_TOKEN=<shared secret, must match apps/host>
```

Worktree paths are derived from each project's own `repoPath` (configured
in project settings), placed in a sibling directory `<repoPath>.worktrees/`.

### Running the host service in dev

The host service is a separate process. To run it alongside the web app:

```bash
# Terminal 1: host service (auto-creates apps/host/.env from .env.example)
pnpm host:dev

# Terminal 2: web app — only needed if you want HTTP boundary instead of
# in-process. Set both env vars in apps/web/.env first:
#   HOST_SERVICE_URL=http://127.0.0.1:4000
#   HOST_SERVICE_TOKEN=<same as apps/host/.env>
pnpm dev

# Verify the boundary:
curl http://localhost:3000/api/v1/host-status
```

When `HOST_SERVICE_URL` is unset, calls stay in-process and the host
service can be left off.
