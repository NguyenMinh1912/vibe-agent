# CI/CD Feature — Implementation Plan (VIBE-125)

> **Status:** Draft v2 for review. Do not start coding until §12 open questions are resolved.

## 1. Goal

Give each project a **CI/CD** sub-section where a user can:

1. Define one or more **workflows** entirely in the UI — no YAML committed to the repo.
2. Pick the **branch** each workflow runs against.
3. Compose a workflow out of an ordered list of **step nodes**. Two node types in v1:
   - **Script** — run a shell script inside the vibe-agent host (in the run's worktree).
   - **SSH** — `ssh` to a remote machine and run a shell script there.
4. **Manually trigger** a workflow → produces a **run** that streams logs from each step.
5. After the run finishes, if files changed in the worktree, **auto-commit** them on the run's branch.

Out of scope for v1: triggers other than manual (no git-event, schedule, or webhook), parallel/matrix jobs, conditional steps / branches in the graph, artifact storage, container/docker-runner steps.

## 2. Domain model

```
Project
 └── Workflow                (name, branch, JSON step list)
      ├── (defined steps as JSON column on Workflow)
      └── Run                (one execution; status, commit, exit code)
           └── StepRun       (per-step status + log offset)

SshCredential (project-scoped, encrypted at rest)
```

| Entity        | Lives where  | Key fields                                                                                                  |
| ------------- | ------------ | ----------------------------------------------------------------------------------------------------------- |
| Workflow      | Per project  | id, projectId, name, branch, steps (jsonb), createdBy, createdAt, updatedAt                                 |
| Run           | Per workflow | id, workflowId, status, branchName, worktreePath, exitCode?, commitSha?, filesChanged, triggeredBy          |
| StepRun       | Per run      | id, runId, stepIndex, stepId, type, name, status, exitCode?, tmuxSessionName, logPath, startedAt, finishedAt |
| SshCredential | Per project  | id, projectId, name, host, port, user, authType (key\|password), secretCipher, secretNonce, createdAt        |

Why split `Run` and `StepRun`: each step is its own tmux session + log file, so the UI can stream one step at a time and show pass/fail per step.

## 3. Step schema (JSON stored on Workflow)

```ts
type Step =
  | {
      id: string;                 // stable uuid, generated on create
      type: "script";
      name: string;               // shown in UI
      script: string;             // shell, run via `sh -c`
      workingDir?: string;        // relative to worktree root
      env?: Record<string,string>;
      continueOnError?: boolean;  // default false
    }
  | {
      id: string;
      type: "ssh";
      name: string;
      credentialId: string;       // FK -> ssh_credentials.id (resolved server-side)
      script: string;             // executed on the remote
      workingDir?: string;        // remote cwd; passed as `cd <dir> && ...`
      env?: Record<string,string>;// forwarded via `-o SendEnv` or inlined
      continueOnError?: boolean;
    };

type WorkflowSpec = {
  steps: Step[];                  // ordered, sequential execution
};
```

Validation: Zod discriminated union (`apps/web/src/lib/validations/ci-cd.ts`). On every PATCH we re-validate the full `steps` array.

We use a JSON column (not normalized step rows) because:
- Steps are author-time config, not runtime data — they belong with the workflow.
- Reordering / inserting / deleting steps in the UI is just `setSteps(newArray)`; no row reshuffling.
- `StepRun` rows below hold the *runtime* state, which is what we actually need indexed.

## 4. Database schema (Drizzle)

New file `apps/web/src/lib/db/schema/ci-cd.ts`:

```ts
// workflows
{
  id: uuid pk,
  projectId: uuid fk -> projects.id (cascade delete),
  name: text not null,
  branch: text not null,                  // e.g. "main", "develop"
  steps: jsonb('steps').$type<Step[]>().notNull().default([]),
  createdBy: uuid fk -> users.id (set null),
  createdAt, updatedAt: timestamp,
}

// runs
{
  id: uuid pk,
  workflowId: uuid fk -> workflows.id (cascade delete),
  status: pgEnum('cicd_run_status', ['pending','running','success','failed','cancelled']),
  branchName: text not null,              // resolved branch at run-time
  worktreePath: text not null,
  hostId: uuid fk -> hosts.id (nullable),
  exitCode: integer,                      // exit code of the first failed step, or 0
  commitSha: text,
  filesChanged: integer,
  triggeredBy: uuid fk -> users.id (set null),
  startedAt, finishedAt, createdAt: timestamp,
}

// step_runs
{
  id: uuid pk,
  runId: uuid fk -> runs.id (cascade delete),
  stepIndex: integer not null,
  stepId: text not null,                  // copied from Workflow.steps[i].id
  type: text not null,                    // 'script' | 'ssh'
  name: text not null,
  status: pgEnum('cicd_step_status', ['pending','running','success','failed','skipped','cancelled']),
  exitCode: integer,
  tmuxSessionName: text,
  logPath: text,
  logOffset: bigint default 0,            // for SSE replay
  startedAt, finishedAt: timestamp,
}

// ssh_credentials
{
  id: uuid pk,
  projectId: uuid fk -> projects.id (cascade delete),
  name: text not null,                    // user-facing, e.g. "staging-server"
  host: text not null,
  port: integer not null default 22,
  user: text not null,
  authType: pgEnum('ssh_auth_type', ['key','password']),
  secretCipher: bytea not null,           // AES-256-GCM encrypted private key OR password
  secretNonce: bytea not null,
  fingerprint: text,                      // optional, computed once for UI display
  createdBy: uuid fk -> users.id (set null),
  createdAt, updatedAt: timestamp,
}
```

Migration: `pnpm db:generate` → review SQL → `pnpm db:migrate`.

### 4.1 Snapshotting steps on a run

When a run starts, we **copy** the workflow's `steps[]` into `step_runs` rows. That means later edits to the workflow's steps **don't rewrite history** of past runs — exactly like GitHub Actions captures a YAML snapshot per run.

## 5. SSH credentials & secrets

### 5.1 Storage

Symmetric encryption with a server-held key (env var `VIBE_CICD_SECRET_KEY` = base64 32-byte AES-256 key, distinct from existing host keys).

- On create/update: `ciphertext, nonce = AES-256-GCM(plaintext, key)`. Store both bytea columns. Never log plaintext.
- On read for execution: decrypt in-memory in the host service only. The web app never sends the plaintext to the client (the credential editor is write-only after first save).
- API responses for `GET /ssh-credentials` return everything **except** ciphertext/nonce.

### 5.2 Execution

Per SSH step, the host:
1. Writes the decrypted private key to a `mode 0600` tempfile under `/tmp/vibe-ci-keys/<runId>/<stepId>.key`.
2. Runs `ssh -i <keyfile> -o StrictHostKeyChecking=accept-new -o BatchMode=yes -p <port> <user>@<host> 'sh -c "<remote-script>"'` inside a tmux session.
3. On step finalize: delete the keyfile. On run finalize: delete the whole `/tmp/vibe-ci-keys/<runId>/` dir.

For `authType=password`: use `sshpass -e` with the password fed via env var, *not* CLI arg. We need to add `sshpass` as a host-side dependency (document it in README).

### 5.3 What we do NOT do in v1

- No SSH-agent forwarding through to the remote (steps are isolated).
- No per-step credential override; one credential per SSH step.
- No `known_hosts` pinning UI — we use `StrictHostKeyChecking=accept-new` (TOFU) and surface the host fingerprint after the first successful run.

## 6. Worktree strategy

Each run gets its own ephemeral worktree at `<repo>.worktrees/ci-cd-<runId>/` branched **from the workflow's configured `branch`** (e.g. `main`).

Branch the worktree is checked out *on*: `vibe/ci-cd-<runId>` — never the user's working branch. This way the auto-commit (§9) targets a sandbox branch we own.

Lifecycle:
- Created when run starts: `git -C <repo> worktree add <path> -b vibe/ci-cd-<runId> origin/<workflow.branch>` (fetches if needed).
- Survives the run for inspection.
- Removed when the run is deleted (or by a TTL sweeper in v2).

## 7. Host service additions

New methods on `HostClient` (`apps/web/src/server/host/protocol.ts` + in-process impl):

```ts
ensureCiCdWorktree(input: {
  runId: string;
  repoPath: string;
  baseBranch: string;       // workflow.branch
}): Promise<{ worktreePath: string; runBranch: string }>;

startCiCdStep(input: {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: Step;               // discriminated union
  resolvedCredential?: {    // pre-decrypted, in-memory only
    host: string; port: number; user: string;
    authType: 'key' | 'password';
    secret: string;         // private key contents or password
  };
}): Promise<{ tmuxSessionName: string; logPath: string }>;

streamCiCdStep(stepRunId: string, fromOffset?: bigint):
  AsyncIterable<{ data: Buffer; offset: bigint }>;

waitCiCdStep(stepRunId: string): Promise<{ exitCode: number; logOffset: bigint }>;

finalizeCiCdRun(runId: string, workflowName: string):
  Promise<{ exitCode: number; filesChanged: number; commitSha?: string }>;

removeCiCdWorktree(runId: string): Promise<void>;
```

Key behaviours:
- `startCiCdStep` for `type=script` wraps the script as `sh -c '<script>; echo $? > <exit-sentinel>'` in a fresh tmux session.
- `startCiCdStep` for `type=ssh`:
  1. Writes credential to tempfile (§5.2).
  2. Builds the ssh command line (key vs password).
  3. Spawns tmux running that ssh command.
- `waitCiCdStep` polls the exit sentinel; returns exit code + final log offset.
- `finalizeCiCdRun`: after the last step, runs `git status --porcelain` → counts files → conditionally commits (§9) → returns the rolled-up status.

## 8. Run orchestration

A new server-side orchestrator (`apps/web/src/server/ci-cd/run-orchestrator.ts`) runs *out of band* (kicked off async like `runAgent`):

```
1. Mark run row `running`, set startedAt.
2. For each step in order:
     a. Mark step_run `running`.
     b. host.startCiCdStep(...)
     c. host.waitCiCdStep(...) -> { exitCode }
     d. Mark step_run `success` / `failed` with exitCode.
     e. If exitCode != 0 and !continueOnError:
            break the loop.
3. Mark remaining step_runs `skipped`.
4. host.finalizeCiCdRun(...) -> auto-commit logic.
5. Mark run `success` if all attempted steps passed, else `failed`.
   Set finishedAt, exitCode (first failure's), commitSha, filesChanged.
6. (Always) host.removeCiCdWorktree(runId)  -- TBD, see §12.
```

Cancellation: `POST /runs/[id]/cancel` sets a tombstone row + kills the current step's tmux. The orchestrator notices the tombstone between steps and marks remaining steps `cancelled`.

## 9. Auto-commit

Same as before, but now lives in `finalizeCiCdRun`:
- Runs `git status --porcelain` in the worktree.
- If non-empty AND (success OR §12 Q2 decides "commit on failure too"):
  - `git add -A`
  - `git -c user.name='vibe-ci' -c user.email='ci@vibe.local' commit -m "ci(<workflow.name>): run <shortRunId>"`
  - Capture the SHA; store on the run row.
- Branch `vibe/ci-cd-<runId>` is local to the worktree — **not pushed**.

## 10. API routes

Under `apps/web/src/app/api/v1/`. Follow `docs/API_ARCHITECTURE.md`.

### Workflows
| Method | Path                                              | Purpose                                |
| ------ | ------------------------------------------------- | -------------------------------------- |
| GET    | `/projects/[id]/ci-cd/workflows`                  | List                                   |
| POST   | `/projects/[id]/ci-cd/workflows`                  | Create (name, branch, steps[])         |
| GET    | `/ci-cd/workflows/[workflowId]`                   | Detail                                 |
| PATCH  | `/ci-cd/workflows/[workflowId]`                   | Edit name / branch / steps             |
| DELETE | `/ci-cd/workflows/[workflowId]`                   | Cascades runs                          |

### Runs
| Method | Path                                              | Purpose                                |
| ------ | ------------------------------------------------- | -------------------------------------- |
| GET    | `/ci-cd/workflows/[workflowId]/runs`              | Paginated list                         |
| POST   | `/ci-cd/workflows/[workflowId]/runs`              | **Trigger a manual run**               |
| GET    | `/ci-cd/runs/[runId]`                             | Run detail + step_runs[]               |
| POST   | `/ci-cd/runs/[runId]/cancel`                      | Cancel in-flight run                   |
| DELETE | `/ci-cd/runs/[runId]`                             | Delete run + remove worktree           |
| GET    | `/ci-cd/runs/[runId]/steps/[stepRunId]/stream`    | SSE: live log for one step             |

### SSH credentials (project-scoped)
| Method | Path                                              | Purpose                                |
| ------ | ------------------------------------------------- | -------------------------------------- |
| GET    | `/projects/[id]/ci-cd/ssh-credentials`            | List (no secrets in response)          |
| POST   | `/projects/[id]/ci-cd/ssh-credentials`            | Create with plaintext key/password     |
| PATCH  | `/ci-cd/ssh-credentials/[credId]`                 | Rotate / rename (secret optional)      |
| DELETE | `/ci-cd/ssh-credentials/[credId]`                 | Block delete if referenced by any step |

Validation in `apps/web/src/lib/validations/ci-cd.ts` covers the Step union, workflow CRUD, and credential CRUD.

## 11. Frontend

### 11.1 Navigation

Add to `ProjectNavItem` in `apps/web/src/components/layout/sidebar-workspace-section.tsx`:

```ts
{ href: `${basePath}/ci-cd`, label: "CI/CD", icon: PlayCircle }
```

### 11.2 Pages

- `apps/web/src/app/(app)/projects/[id]/ci-cd/page.tsx` — workflows list + "New workflow" + link to credentials.
- `apps/web/src/app/(app)/projects/[id]/ci-cd/settings/credentials/page.tsx` — SSH credentials CRUD.
- `apps/web/src/app/(app)/projects/[id]/ci-cd/[workflowId]/page.tsx` — workflow editor (name, branch, step editor) + run history + **Run** button.
- `apps/web/src/app/(app)/projects/[id]/ci-cd/runs/[runId]/page.tsx` — run detail: vertical timeline of steps; click a step to expand its log viewer.

### 11.3 Step editor UI (v1: ordered list)

A `StepListEditor` component:
- Vertical list of step cards, each draggable (use `@dnd-kit` or whatever the codebase already pulls in — check `components/ui` first).
- "Add step" button → dropdown picking type (`script` | `ssh`).
- Per-card editor form rendered conditionally on type:
  - **Script:** name, script (Monaco / `textarea` first-pass), workingDir, env table, continueOnError checkbox.
  - **SSH:** name, credential selector (with "+ New credential" link), script, workingDir, env table, continueOnError checkbox.
- Save button → PATCH the whole `steps` array (idempotent).

We deliberately stay with an **ordered list**, not a node graph canvas, for v1. The schema supports DAGs later (just add `dependsOn?: string[]` to `Step`), but the UI surface area for a graph editor is too large to ship in this ticket.

### 11.4 Components (in `apps/web/src/components/features/ci-cd/`)

- `workflow-list.tsx`
- `workflow-form.tsx` (name + branch)
- `step-list-editor.tsx` + `step-card-script.tsx` + `step-card-ssh.tsx`
- `ssh-credential-list.tsx` + `ssh-credential-form-dialog.tsx`
- `run-list-table.tsx`
- `run-detail-timeline.tsx`
- `step-log-viewer.tsx` (xterm.js wrapper around the per-step SSE)
- `trigger-run-button.tsx`
- `run-status-badge.tsx`, `step-status-badge.tsx`

## 12. Open questions (resolve before coding)

1. **Branch resolution**: workflow stores `branch: string`. Should the worktree be created from `origin/<branch>` (always fresh fetch) or from the local branch? Suggest: `git fetch origin <branch>` then `git worktree add ... origin/<branch>`. Slower but predictable.
2. **Auto-commit on failure?** Same as v1 plan. Recommendation: commit only when the run finishes `success`. Task description is ambiguous ("if have file change") — need a call.
3. **What "host" does SSH connect from?** From the vibe-agent host service (`apps/host`). That host needs outbound network access + the OpenSSH client + (for password auth) `sshpass`. Acceptable?
4. **Encryption key rotation**: `VIBE_CICD_SECRET_KEY` is a single symmetric key. Rotation requires re-encrypting every credential. v1: no rotation support; v2: add a `keyVersion` column.
5. **Credential sharing across projects**: credentials are project-scoped in this plan. If users want shared credentials across many projects, we'd need a workspace-level scope. v1: project-scoped only.
6. **continueOnError default**: should default be `false` (recommended) or `true`? v1: `false`.
7. **Step concurrency**: sequential only in v1, schema supports parallel later. OK?
8. **Cancel mid-step**: kill tmux mid-stream means the remote command may keep running on the SSH target (we don't have a clean shutdown channel). v1: document this caveat in the UI; v2: support remote PID tracking + `ssh ... kill <pid>`.
9. **Concurrency cap per workflow**: allow N parallel runs of the same workflow? v1 suggestion: allow, each gets its own worktree + ci-cd-<runId> branch.
10. **Cleanup policy for finished worktrees**: remove on success but keep on failure (for debugging)? Or always keep until user deletes? v1 suggestion: always keep, ship `DELETE /runs/[id]` route.
11. **Permissions**: same project access = can edit workflows + credentials + trigger? Or split (e.g., editor vs runner)? v1: single tier, same as project access.
12. **Notifications**: push notification when a run finishes? Out of scope for v1; schema has `triggeredBy` so we can route later.

## 13. Phased rollout

**Phase A — schema + credentials + host primitives:**
- New tables, migration.
- `ssh_credentials` CRUD API + encryption util.
- `HostClient` methods (worktree, startStep for script + ssh, waitStep, finalizeRun).
- Unit tests: encryption round-trip, finalize commit path, ssh-command construction (no real network).

**Phase B — workflow CRUD + step editor:**
- Workflow + step JSON validation.
- `/ci-cd/workflows` CRUD routes.
- Project nav sub-item, workflows list, workflow editor with `StepListEditor`, credentials settings page.

**Phase C — runs + streaming:**
- Run trigger route, orchestrator.
- Run detail page, per-step log streaming (SSE), cancel, delete.

**Phase D — polish:**
- Status badges, empty states, error toasts, run history filters, diff link from `commitSha`.

**Phase E (later, not in this ticket):** schedule/git-event triggers, DAG step graphs, conditional steps, artifacts, container-based runners, push-on-commit, workspace-scoped credentials.

## 14. Files touched (estimate)

New:
- `apps/web/src/lib/db/schema/ci-cd.ts`
- `apps/web/src/lib/validations/ci-cd.ts`
- `apps/web/src/lib/crypto/secret-box.ts` (AES-256-GCM helpers)
- `apps/web/src/server/ci-cd/{workflow.service.ts, run.service.ts, run-orchestrator.ts, ssh-credential.service.ts, finalize.ts}`
- `apps/web/src/app/api/v1/projects/[id]/ci-cd/workflows/route.ts`
- `apps/web/src/app/api/v1/projects/[id]/ci-cd/ssh-credentials/route.ts`
- `apps/web/src/app/api/v1/ci-cd/workflows/[workflowId]/{route.ts, runs/route.ts}`
- `apps/web/src/app/api/v1/ci-cd/runs/[runId]/{route.ts, cancel/route.ts, steps/[stepRunId]/stream/route.ts}`
- `apps/web/src/app/api/v1/ci-cd/ssh-credentials/[credId]/route.ts`
- `apps/web/src/app/(app)/projects/[id]/ci-cd/{page.tsx, [workflowId]/page.tsx, runs/[runId]/page.tsx, settings/credentials/page.tsx}`
- `apps/web/src/components/features/ci-cd/*` (≈10 components)
- `apps/host/src/ci-cd/{worktree.ts, run-step.ts, ssh-step.ts, finalize.ts}` (or under `apps/web/src/server/host/in-process/` until extracted)

Modified:
- `apps/web/src/components/layout/sidebar-workspace-section.tsx`
- `apps/web/src/server/host/protocol.ts` — add 6 new methods
- `apps/web/src/server/host/in-process/index.ts`
- `apps/host/.env.example` + README — note `sshpass` requirement + `VIBE_CICD_SECRET_KEY`
- `drizzle/` — generated migration

Rough total: ~14 new backend files, ~10 components, 4 new DB tables, 6 host methods, 1 crypto utility.
