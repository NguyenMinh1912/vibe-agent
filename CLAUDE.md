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
Project → Issues → Sessions
                      └── GitWorktree (isolated branch per session)
                      └── ClaudeCodeProcess (PTY process)
```

- **Project:** top-level container (like a Linear team/project)
- **Issue:** work item with title, description, status, priority
- **Session:** a Claude Code invocation tied to an issue; each session owns one git worktree and one PTY process
- A single issue can have multiple sessions (sequential or parallel attempts)

### Key Architectural Decisions

**Git worktree isolation:** When a session starts, the server runs `git worktree add <path> -b <branch>` under the target repo. The Claude Code CLI is then launched inside that worktree path. On session end/delete, the worktree is removed with `git worktree remove`.

**PTY streaming:** Sessions use `node-pty` to spawn `claude` (or `claude-code`) as a pseudo-terminal process. I/O is streamed to the browser via WebSocket or SSE. The browser renders it with `xterm.js`.

**Session multiplexing:** Multiple concurrent sessions per issue are supported. Each gets its own worktree path (`worktrees/<issue-id>/<session-id>`) and independent PTY.

### Directory Layout (planned)

```
src/
  app/                  # Next.js App Router pages and API routes
    api/
      sessions/         # Session CRUD, start/stop, I/O stream endpoint
      issues/           # Issue CRUD
      projects/         # Project CRUD
    (dashboard)/        # Main UI — kanban/list views
    issues/[id]/        # Issue detail with session panel
  components/           # shadcn + custom components
    terminal/           # xterm.js wrapper component
    sessions/           # Session list, session card
    issues/             # Issue form, issue card
  lib/
    db/
      schema.ts         # Drizzle schema (single source of truth)
      index.ts          # Drizzle client
    sessions/
      worktree.ts       # git worktree create/remove helpers
      pty.ts            # node-pty spawn/attach helpers
      manager.ts        # in-memory session registry (pid, pty, status)
  drizzle/              # Generated migration files
drizzle.config.ts
```

### Database Schema (key tables)

- `projects` — id, name, repo_path (absolute path to the git repo being worked on)
- `issues` — id, project_id, title, description, status, priority, created_at
- `sessions` — id, issue_id, worktree_path, branch_name, status (pending/running/stopped/done), created_at
- `session_logs` — id, session_id, data (terminal chunk), timestamp — for persisting replay

### Session Lifecycle

1. User clicks "New Session" on an issue
2. API creates a `sessions` row, calls `git worktree add`
3. API spawns Claude Code via `node-pty`, stores PID in memory (SessionManager)
4. Browser opens the issue detail page → WebSocket connects to `/api/sessions/[id]/stream`
5. Server pipes PTY output to WS; browser input is written back to PTY stdin
6. On disconnect the PTY keeps running; reconnect replays recent `session_logs`
7. User can stop/delete session → kills PTY, removes worktree

### Environment Variables

```
DATABASE_URL=postgresql://...
REPO_BASE_PATH=           # absolute path to the workspace where worktrees are created
```
