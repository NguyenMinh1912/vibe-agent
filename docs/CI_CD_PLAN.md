# CI/CD Feature — Implementation Plan (VIBE-125)

> **Status:** Draft for review. Do not start coding until §10 open questions are resolved.

## 1. Goal

Give each project a **CI/CD** sub-section where a user can:

1. Define one or more **workflows** (a named shell command to run in the project repo).
2. **Manually trigger** a workflow → produces a **run** with streamed logs.
3. After a run finishes, if files changed in the workspace, **auto-commit** them on the run's branch.

Out of scope for v1: triggers other than manual (no git-event, schedule, or webhook), parallel/matrix jobs, secrets management, artifact storage, multi-step pipelines.

## 2. Domain model

```
Project
 └── Workflow         (user-defined, e.g. "Run tests", "Build", "Lint")
      └── Run         (one execution of the workflow; streams logs, ends success/failed)
```

| Entity   | Lives where     | Key fields                                                         |
| -------- | --------------- | ------------------------------------------------------------------ |
| Workflow | Per project     | id, projectId, name, command, workingDir?, createdBy, createdAt    |
| Run      | Per workflow    | id, workflowId, status, branchName, worktreePath, tmuxSessionName, exitCode?, commitSha?, startedAt, finishedAt, triggeredBy |

We deliberately mirror the `sessions` table so we can reuse host-side primitives (tmux + log streaming + auto-commit) without inventing a new runtime.

## 3. Database schema (Drizzle)

Two new tables in `apps/web/src/lib/db/schema/`. New file `ci-cd.ts`.

```ts
// workflows
{
  id: uuid pk,
  projectId: uuid fk -> projects.id (cascade delete),
  name: text not null,
  command: text not null,              // shell command, run via `sh -c`
  workingDir: text,                    // optional subdir relative to worktree
  createdBy: uuid fk -> users.id (set null),
  createdAt, updatedAt: timestamp,
}

// runs
{
  id: uuid pk,
  workflowId: uuid fk -> workflows.id (cascade delete),
  status: pgEnum('cicd_run_status', ['pending','running','success','failed','cancelled']),
  branchName: text not null,
  worktreePath: text not null,
  tmuxSessionName: text not null,
  hostId: uuid fk -> hosts.id (nullable, like sessions),
  exitCode: integer,
  commitSha: text,                     // set if auto-commit happened
  filesChanged: integer,               // count, for UI summary
  triggeredBy: uuid fk -> users.id (set null),
  startedAt, finishedAt, createdAt: timestamp,
}
```

We do **not** add a `cicd_run_logs` table. Logs stream from tmux + on-disk log file (same pattern as `sessions` — see `session.service.ts` and `tmuxBootstrap`'s `outputPath`).

Migration: `pnpm db:generate` after adding the schema, then `pnpm db:migrate`.

## 4. Worktree strategy

Each run gets its **own ephemeral worktree** at `<repo>.worktrees/ci-cd-<runId>/`, branched from the project's default branch (configurable in v2; default = `main` for v1).

Why a fresh worktree per run rather than reusing the main repo path:
- Isolation: a failed run can't corrupt the main checkout.
- Concurrent runs of different workflows on the same project don't collide.
- Auto-commit goes onto a known branch we control (`vibe/ci-cd-<runId>`), never the user's working branch.
- Cleanup is trivial: `git worktree remove --force <path>` when run is deleted.

Worktree lifecycle:
- Created when run starts (host: `ensureCiCdWorktree(runId, projectId)`).
- Survives the run so the user can inspect logs + diff.
- Removed when the run is deleted, or after a TTL (v2).

## 5. Host service additions

New methods on `HostClient` (in `apps/web/src/server/host/protocol.ts` + in-process impl):

```ts
ensureCiCdWorktree(input: { runId, repoPath, branchName }): Promise<{ worktreePath }>
startCiCdRun(input: { runId, worktreePath, command, workingDir? }):
  Promise<{ tmuxSessionName, outputPath }>
streamCiCdRun(runId): AsyncIterable<{ data, ts }>      // SSE / WS source
finalizeCiCdRun(runId): Promise<{ exitCode, filesChanged, commitSha? }>
removeCiCdWorktree(runId): Promise<void>
```

Implementation:
- `ensureCiCdWorktree` → wraps existing worktree util, branches from project default.
- `startCiCdRun` → reuses `tmuxBootstrap({ name, cwd, command, outputPath })` already used by sessions.
- `streamCiCdRun` → reuses `streamTmuxOutput` pattern.
- `finalizeCiCdRun`:
  1. Wait for tmux session to exit; capture exit code (write a sentinel — e.g. wrap command as `sh -c '<cmd>; echo $? > .vibe-exit'`).
  2. Run `git -C <worktree> status --porcelain` → count changed files.
  3. If changes exist: `git add -A && git -c user.name='vibe-ci' -c user.email='ci@vibe' commit -m "ci: <workflow.name> run <runId>"`. Return `commitSha`.
  4. Update run row: status, exitCode, filesChanged, commitSha, finishedAt.

All host work routes through `getHostClient()`, never imports `child_process` from the web app (per `CLAUDE.md`).

## 6. API routes

Under `apps/web/src/app/api/v1/`. All follow the envelope from `docs/API_ARCHITECTURE.md`.

| Method | Path                                              | Purpose                              |
| ------ | ------------------------------------------------- | ------------------------------------ |
| GET    | `/projects/[id]/ci-cd/workflows`                  | List workflows for a project         |
| POST   | `/projects/[id]/ci-cd/workflows`                  | Create workflow (name + command)     |
| PATCH  | `/ci-cd/workflows/[workflowId]`                   | Rename / edit command                |
| DELETE | `/ci-cd/workflows/[workflowId]`                   | Delete workflow (cascades runs)      |
| GET    | `/ci-cd/workflows/[workflowId]/runs`              | List runs (paginated)                |
| POST   | `/ci-cd/workflows/[workflowId]/runs`              | **Trigger a manual run**             |
| GET    | `/ci-cd/runs/[runId]`                             | Run detail (status, commit, etc.)    |
| GET    | `/ci-cd/runs/[runId]/stream`                      | SSE: live log stream                 |
| POST   | `/ci-cd/runs/[runId]/cancel`                      | Kill the run's tmux session          |
| DELETE | `/ci-cd/runs/[runId]`                             | Delete run + remove its worktree     |

Trigger flow (mirrors session start):
1. `requireSession(req)` → auth.
2. Insert `runs` row with status `pending`.
3. `host.ensureCiCdWorktree(...)`.
4. `host.startCiCdRun(...)` → update row to `running`, store `tmuxSessionName`.
5. Spawn an async finalizer (in host, similar to `runAgent`'s detached pattern) that waits for exit and calls `finalizeCiCdRun`.
6. Return `201 { runId, status: "running" }`.

Validation schemas live in `apps/web/src/lib/validations/ci-cd.ts`. Command is stored verbatim — no parsing — and executed via `sh -c` inside the worktree (no shell injection concern *for vibe-agent itself* because the user is also the operator; same trust model as the existing PTY).

## 7. Frontend

### 7.1 Navigation

Add a new sub-item to `ProjectNavItem` in `apps/web/src/components/layout/sidebar-workspace-section.tsx`:

```ts
{ href: `${basePath}/ci-cd`, label: "CI/CD", icon: PlayCircle }
```

### 7.2 Routes

- `apps/web/src/app/(app)/projects/[id]/ci-cd/page.tsx` — workflow list + "New workflow" button.
- `apps/web/src/app/(app)/projects/[id]/ci-cd/[workflowId]/page.tsx` — workflow detail: command, edit, run history table, big **Run** button.
- `apps/web/src/app/(app)/projects/[id]/ci-cd/runs/[runId]/page.tsx` — run detail: xterm.js log viewer (reuse existing terminal component), status badge, exit code, "Files changed: N", commit SHA + link to diff if present, Cancel button while running.

### 7.3 Components (in `apps/web/src/components/features/ci-cd/`)

- `workflow-list.tsx`
- `workflow-form-dialog.tsx` (create/edit)
- `run-list-table.tsx`
- `run-status-badge.tsx`
- `run-log-viewer.tsx` (thin wrapper around the existing xterm component, pointed at the SSE stream)
- `trigger-run-button.tsx`

## 8. Auto-commit detail

Per the task description ("Create commit after done job if have file change"):

- Triggered automatically in `finalizeCiCdRun`, **regardless of exit code** (so failed builds that wrote artifacts/lockfiles still capture state) — TBD in §10.
- Commit author: `vibe-ci <ci@vibe.local>` so it's distinguishable from user commits.
- Commit message format: `ci(<workflow.name>): run <shortRunId>` — extendable later.
- Commit lands on the run's branch `vibe/ci-cd-<runId>`, **not pushed**. User can inspect / cherry-pick later.
- Run row stores `commitSha` so the UI can deep-link to the diff (reuse `scmFileDiff` host method).

## 9. Streaming + reconnect

Reuse the exact pattern from sessions:
- tmux capture-pane file at `/tmp/vibe-ci-<runId>.log` is the source of truth.
- Browser opens SSE on `/api/v1/ci-cd/runs/[runId]/stream`.
- On reconnect, replay from byte offset stored on the run row (`logOffset bigint` — mirror `agentNdjsonOffset`).

## 10. Open questions (resolve before coding)

1. **Default branch for v1**: hardcode `main`, or look up the project's actual default branch via `git symbolic-ref refs/remotes/origin/HEAD`? Suggest: hardcode for v1, add config in v2.
2. **Auto-commit on failure?** Commit even when exit code ≠ 0, or only on success? My recommendation: commit on success only — failed runs often leave junk. The task says "if have file change" without conditioning on success, so this needs a call.
3. **Concurrency cap**: allow N parallel runs per workflow, or queue them? v1 suggestion: allow parallel (each gets its own worktree), no queue.
4. **Workflow command surface**: single `command` string, or array of steps with names? v1 suggestion: single string for simplicity. GitHub-Actions-style steps in v2.
5. **Working dir**: needed in v1, or always run at worktree root? Suggestion: ship with optional `workingDir` field; default to root.
6. **Cleanup policy for old runs/worktrees**: keep forever, or TTL? Suggestion: keep forever in v1; ship `DELETE /runs/[id]` and add a sweeper later.
7. **Permissions**: any user with project access can trigger? Or workflow-level perms? v1: same as project access.
8. **Should runs appear in the home/notifications feed** (push notifications on finish)? Out of scope for v1 IMO — but the schema should already let us add it (the `users.id` triggeredBy is there for future routing).

## 11. Phased rollout

**Phase A — schema + host primitives (no UI):**
- Add `workflows` + `runs` tables, migrate.
- Add `HostClient` methods + in-process impl.
- Unit-test `finalizeCiCdRun` for the dirty-files / commit path.

**Phase B — API + minimal UI:**
- All routes from §6.
- Project sub-nav entry + workflow list + create dialog.
- Trigger button + run detail page with streaming logs.

**Phase C — polish:**
- Cancel button, delete run, diff link from commitSha, empty states, error toasts.

**Phase D (later, not in this ticket):** schedule triggers, git-event triggers, secrets, artifacts, multi-step pipelines.

## 12. Files touched (estimate)

New:
- `apps/web/src/lib/db/schema/ci-cd.ts`
- `apps/web/src/lib/validations/ci-cd.ts`
- `apps/web/src/server/ci-cd/{workflow.service.ts,run.service.ts,scm-finalize.ts}`
- `apps/web/src/app/api/v1/projects/[id]/ci-cd/workflows/route.ts`
- `apps/web/src/app/api/v1/ci-cd/workflows/[workflowId]/{route.ts,runs/route.ts}`
- `apps/web/src/app/api/v1/ci-cd/runs/[runId]/{route.ts,stream/route.ts,cancel/route.ts}`
- `apps/web/src/app/(app)/projects/[id]/ci-cd/{page.tsx,[workflowId]/page.tsx,runs/[runId]/page.tsx}`
- `apps/web/src/components/features/ci-cd/*` (≈6 components)
- `apps/host/src/ci-cd/{worktree.ts,run.ts,finalize.ts}` (if extracted later; otherwise live in `apps/web/src/server/host/in-process/`)

Modified:
- `apps/web/src/components/layout/sidebar-workspace-section.tsx` — add nav item
- `apps/web/src/server/host/protocol.ts` — add 5 new methods
- `apps/web/src/server/host/in-process/index.ts` — implement them
- `drizzle/` — generated migration

Roughly: 8–10 new files for backend, ~6 components, 1 schema, 1 migration, 5 host methods.
