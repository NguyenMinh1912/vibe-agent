# CI/CD Feature — Implementation Plan (VIBE-125)

> **Status:** Draft v3 for review. Do not start coding until §12 open questions are resolved.

## 1. Goal

Give each project a **CI/CD** sub-section where a user can:

1. Define one or more **workflows** entirely in the UI. Workflows are authored as **YAML** (GitHub-Actions-style) and stored in the database — no file is committed to the user's repo.
2. Edit a workflow either in a **YAML text editor** or a **form editor**; both views read/write the same canonical YAML spec.
3. Pick the **branch** each workflow runs against (declared in the YAML).
4. Compose a workflow out of an ordered list of **step nodes**. Two node types in v1:
   - **Script** — run a shell script inside the vibe-agent host (in the run's worktree).
   - **SSH** — `ssh` to a remote machine and run a shell script there.
5. **Manually trigger** a workflow → produces a **run** that streams logs from each step.
6. After the run finishes, if files changed in the worktree, **auto-commit** them on the run's branch.

Out of scope for v1: triggers other than manual (no git-event, schedule, or webhook), parallel/matrix jobs, conditional steps / branches in the graph, artifact storage, container/docker-runner steps, syncing the YAML spec back to a file in the user's repo (could be a v2 import/export).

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
| Workflow      | Per project  | id, projectId, name, spec (yaml text), createdBy, createdAt, updatedAt                                      |
| Run           | Per workflow | id, workflowId, status, branchName, worktreePath, exitCode?, commitSha?, filesChanged, triggeredBy, specSnapshot |
| StepRun       | Per run      | id, runId, stepIndex, stepId, type, name, status, exitCode?, tmuxSessionName, logPath, startedAt, finishedAt |
| SshCredential | Per project  | id, projectId, name, host, port, user, authType (key\|password), secretCipher, secretNonce, createdAt        |

Why split `Run` and `StepRun`: each step is its own tmux session + log file, so the UI can stream one step at a time and show pass/fail per step.

## 3. Workflow spec (YAML — canonical format)

The user authors and stores YAML. The shape is GitHub-Actions-flavoured but minimal:

```yaml
# Required: human-readable workflow name (matches workflows.name column).
name: Run tests

# Required: branch the worktree is created from.
branch: main

# Required: ordered list of step nodes.
steps:
  - name: Install deps               # required
    type: script                     # required; "script" | "ssh"
    script: |                        # required
      pnpm install --frozen-lockfile
    workingDir: apps/web             # optional, relative to worktree root
    env:                             # optional
      NODE_ENV: test
    continueOnError: false           # optional, default false

  - name: Run unit tests
    type: script
    script: pnpm test
    continueOnError: true

  - name: Deploy to staging
    type: ssh
    credential: staging-server       # references ssh_credentials.name in this project
    script: |
      cd /var/www/app
      git pull
      pm2 reload all
    workingDir: /var/www/app         # optional remote cwd (cd-prefixed)
    env:                             # forwarded with SendEnv / inlined
      DEPLOY_TARGET: blue
    continueOnError: false
```

### 3.1 Validation pipeline

1. Parse YAML with a safe loader (`yaml` package, `parse()` — no anchors/aliases that materialize objects beyond plain types).
2. Run through a Zod discriminated-union schema (`apps/web/src/lib/validations/ci-cd.ts`):
   - `name: z.string().min(1)`
   - `branch: z.string().min(1)`
   - `steps: z.array(StepUnion).min(1)`
   - `StepUnion`: `script` vs `ssh` discriminated on `type`.
3. Resolve credential names → ids (lookup in `ssh_credentials` by `(projectId, name)`). Unknown names fail validation with a precise line/col error.
4. Assign stable `stepId`s. The YAML doesn't carry them — the server derives them deterministically as `sha1(name + index)` short hash so re-saving doesn't churn ids unless steps are renamed/reordered. (Trade-off in §12.)

### 3.2 Why YAML in the DB, not in the repo

- The user explicitly asked for UI-managed config, not files committed to source.
- Storing as text preserves the user's formatting and comments verbatim — important once you let people edit YAML directly.
- A normalized table per step would not round-trip comments and would force a schema migration on every config-shape change.
- The runtime needs typed objects (Step[]); we get those by parsing+validating on read.

### 3.3 Validation on the client

The YAML editor lives in the browser. We ship the **same Zod schema** to the client so the form editor and the raw-YAML editor both surface errors before submit. The server re-validates as the source of truth.

### 3.4 Why we keep both editors

- **Form editor** is what most users want — guided, type-aware, dropdowns for credentials, drag-to-reorder. Generates YAML.
- **YAML editor** is for power users, copy-paste from elsewhere, bulk edits, AI-generated configs. Free-form text with inline error markers.
- Both write the same canonical `spec` YAML column. When the user switches tabs, the form view re-parses the current YAML; if it's invalid, we show a "fix YAML to enable form view" banner.

### 3.5 Snapshotting on a run

When a run starts, the validated YAML is also copied into `runs.specSnapshot` so later workflow edits don't rewrite the history of past runs. Each `step_runs` row is derived from this snapshot, not from the live workflow.

## 4. Database schema (Drizzle)

New file `apps/web/src/lib/db/schema/ci-cd.ts`:

```ts
// workflows
{
  id: uuid pk,
  projectId: uuid fk -> projects.id (cascade delete),
  name: text not null,                    // mirrors top-level `name:` in YAML (denormalized for sort/filter)
  spec: text not null,                    // raw YAML, canonical source of truth
  specVersion: integer not null default 1,// for forward-compat if the schema evolves
  createdBy: uuid fk -> users.id (set null),
  createdAt, updatedAt: timestamp,
}

// runs
{
  id: uuid pk,
  workflowId: uuid fk -> workflows.id (cascade delete),
  status: pgEnum('cicd_run_status', ['pending','running','success','failed','cancelled']),
  branchName: text not null,              // resolved at run-time from spec.branch
  worktreePath: text not null,
  hostId: uuid fk -> hosts.id (nullable),
  exitCode: integer,                      // exit code of the first failed step, or 0
  commitSha: text,
  filesChanged: integer,
  specSnapshot: text not null,            // frozen YAML at trigger time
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

### 4.1 Snapshotting on a run

When a run starts, the validated YAML is **copied verbatim** into `runs.specSnapshot`, and one `step_runs` row is created per parsed step. Later workflow edits don't rewrite history of past runs — same model as GitHub Actions, where the runner pins the workflow file at SHA.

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
| Method | Path                                              | Purpose                                                 |
| ------ | ------------------------------------------------- | ------------------------------------------------------- |
| GET    | `/projects/[id]/ci-cd/workflows`                  | List (name, derived branch, last-run summary)           |
| POST   | `/projects/[id]/ci-cd/workflows`                  | Create — body: `{ spec: string }` (YAML text)            |
| GET    | `/ci-cd/workflows/[workflowId]`                   | Detail — returns `{ spec, parsed? , validationErrors? }` |
| PATCH  | `/ci-cd/workflows/[workflowId]`                   | Edit — body: `{ spec: string }` (YAML text)              |
| POST   | `/ci-cd/workflows/validate`                       | Validate YAML without persisting (for live editor)      |
| DELETE | `/ci-cd/workflows/[workflowId]`                   | Cascades runs                                           |

The validate endpoint takes `{ projectId, spec }` and returns `{ ok: true, parsed }` or `{ ok: false, errors: [{ line, col, message, path }] }` so the editor can show inline markers without round-tripping the DB.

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

### 11.3 Workflow editor — two synced views

The workflow detail page has tabbed editor with **YAML** and **Form** as the two views over the same `spec` string.

**Tab: YAML**
- Monaco editor (already shipped — check `components/` for an existing `<CodeEditor>` before adding the dep).
- YAML language mode + a custom validator that runs the client-side Zod schema on each change (debounced).
- Inline error markers from the validator (line/col → squiggle + hover message).
- "Format" button (yaml stringify of the parsed AST). Note: formatting drops comments — confirm with the user via a modal before applying.
- Save button → PATCH the full `spec`.

**Tab: Form**
- The `StepListEditor` component drives a structured view *derived from* the parsed YAML:
  - Header fields: `name`, `branch`.
  - Step list: vertical, drag-to-reorder (use `@dnd-kit` or whatever is already imported — check `components/ui` first).
  - "Add step" button → dropdown for `script` | `ssh`.
  - Per-card editor:
    - **Script:** name, script (textarea / mini code editor), workingDir, env key/value table, continueOnError toggle.
    - **SSH:** name, credential selector (with "+ New credential" link), script, workingDir, env table, continueOnError toggle.
- On save, the form view re-serializes the structure to YAML and PATCHes. **Comments are lost** when saving from the form view — the editor surfaces a one-time toast warning the first time.
- If the YAML in the DB is currently invalid, the Form tab shows a banner: "YAML has errors — fix in the YAML tab to enable form editing" with a jump-to-line link.

We deliberately ship an **ordered list**, not a node graph canvas, for v1. The YAML schema is forward-compatible with DAGs (add `dependsOn: [stepName]` later), and we can swap in a graph view in v2 without changing the storage format.

### 11.4 Components (in `apps/web/src/components/features/ci-cd/`)

- `workflow-list.tsx`
- `workflow-editor.tsx` — owns the YAML/Form tab state + shared `spec` string
- `workflow-yaml-editor.tsx` — Monaco-backed YAML view + live Zod validation
- `step-list-editor.tsx` + `step-card-script.tsx` + `step-card-ssh.tsx`
- `ssh-credential-list.tsx` + `ssh-credential-form-dialog.tsx`
- `run-list-table.tsx`
- `run-detail-timeline.tsx`
- `step-log-viewer.tsx` (xterm.js wrapper around the per-step SSE)
- `trigger-run-button.tsx`
- `run-status-badge.tsx`, `step-status-badge.tsx`

Shared client utilities (`apps/web/src/lib/ci-cd/`):
- `spec-parse.ts` — YAML → typed `WorkflowSpec` + line-aware error mapping
- `spec-serialize.ts` — typed → YAML (used by the Form view on save)
- `spec-schema.ts` — Zod schemas (single source, re-exported by server too)

## 12. Open questions (resolve before coding)

1. **Branch resolution**: workflow's `branch:` field. Worktree from `origin/<branch>` (always fresh fetch) or local branch ref? Suggest: `git fetch origin <branch>` then `git worktree add ... origin/<branch>`.
2. **Auto-commit on failure?** Recommendation: commit only when the run finishes `success`. Task description is ambiguous ("if have file change") — need a call.
3. **SSH host dependencies**: the vibe-agent host (`apps/host`) needs outbound network access, the OpenSSH client, and (for password auth) `sshpass`. Acceptable to require these on the host?
4. **Step `id` stability**: deriving `stepId = sha1(name + index)` means renaming or reordering a step changes its id, which breaks log-link permalinks across runs. Alternative: inject an `id:` field into the YAML on first save (visible to the user, possibly noisy). v1 suggestion: derived ids; permalinks point to `runId/stepIndex` not stepId.
5. **YAML comment preservation when saving from the Form view**: form save → re-serialized YAML loses comments. Acceptable with a one-time warning? Alternative: keep comments by patching the YAML AST (complex; library: `yaml`'s `Document` API). v1: lose comments + warn.
6. **Credential reference syntax**: `credential: staging-server` uses the credential's human name. If the user renames the credential, every workflow referencing it breaks unless we cascade-update. Alternative: `credential: cred_<uuid>` (stable, ugly). v1 suggestion: by name + we block renaming a credential if any workflow references it.
7. **Encryption key rotation**: `VIBE_CICD_SECRET_KEY` is a single key. v1: no rotation support; v2: add a `keyVersion` column.
8. **Credential sharing across projects**: project-scoped only in v1.
9. **continueOnError default**: `false`.
10. **Step concurrency**: sequential only in v1.
11. **Cancel mid-step**: killing tmux mid-stream leaves the remote SSH command running on the target. v1: surface caveat in UI; v2: remote PID tracking.
12. **Concurrency cap per workflow**: allow N parallel runs (each its own worktree + ci-cd-<runId> branch)?
13. **Cleanup policy for finished worktrees**: keep forever (manual delete) vs. TTL? v1: keep forever.
14. **Permissions**: same project access = full edit + trigger? v1: single tier.
15. **Import/export YAML to/from a file in the user's repo**: not in v1 scope per the user's "don't store in source code" requirement, but worth confirming this *stays* out for v2.

## 13. Phased rollout

**Phase A — schema + spec parser + credentials + host primitives:**
- New tables, migration.
- `spec-schema.ts` (Zod) + `spec-parse.ts` (YAML → typed) + `spec-serialize.ts` — shared between web client and server.
- `ssh_credentials` CRUD API + encryption util.
- `HostClient` methods (worktree, startStep for script + ssh, waitStep, finalizeRun).
- Unit tests: YAML parse + Zod validation round-trip, encryption round-trip, finalize commit path, ssh-command construction (no real network).

**Phase B — workflow CRUD + dual-view editor:**
- `/ci-cd/workflows` CRUD + `/validate` routes.
- Project nav sub-item, workflows list, credentials settings page.
- Workflow editor with **YAML tab** (Monaco + live validation) and **Form tab** (`StepListEditor`).

**Phase C — runs + streaming:**
- Run trigger route, orchestrator.
- Run detail page, per-step log streaming (SSE), cancel, delete.

**Phase D — polish:**
- Status badges, empty states, error toasts, run history filters, diff link from `commitSha`, "show YAML snapshot" panel on a run for reproducibility.

**Phase E (later, not in this ticket):** schedule/git-event triggers, DAG step graphs (`dependsOn:`), conditional steps, artifacts, container-based runners, push-on-commit, workspace-scoped credentials, optional import/export of the YAML to a file in the user's repo.

## 14. Files touched (estimate)

New:
- `apps/web/src/lib/db/schema/ci-cd.ts`
- `apps/web/src/lib/ci-cd/spec-schema.ts` (Zod, shared client+server)
- `apps/web/src/lib/ci-cd/spec-parse.ts` (YAML → typed + line-aware errors)
- `apps/web/src/lib/ci-cd/spec-serialize.ts` (typed → YAML, used by Form save)
- `apps/web/src/lib/crypto/secret-box.ts` (AES-256-GCM helpers)
- `apps/web/src/server/ci-cd/{workflow.service.ts, run.service.ts, run-orchestrator.ts, ssh-credential.service.ts, finalize.ts}`
- `apps/web/src/app/api/v1/projects/[id]/ci-cd/workflows/route.ts`
- `apps/web/src/app/api/v1/projects/[id]/ci-cd/ssh-credentials/route.ts`
- `apps/web/src/app/api/v1/ci-cd/workflows/[workflowId]/{route.ts, runs/route.ts}`
- `apps/web/src/app/api/v1/ci-cd/workflows/validate/route.ts`
- `apps/web/src/app/api/v1/ci-cd/runs/[runId]/{route.ts, cancel/route.ts, steps/[stepRunId]/stream/route.ts}`
- `apps/web/src/app/api/v1/ci-cd/ssh-credentials/[credId]/route.ts`
- `apps/web/src/app/(app)/projects/[id]/ci-cd/{page.tsx, [workflowId]/page.tsx, runs/[runId]/page.tsx, settings/credentials/page.tsx}`
- `apps/web/src/components/features/ci-cd/*` (≈11 components incl. yaml editor)
- `apps/host/src/ci-cd/{worktree.ts, run-step.ts, ssh-step.ts, finalize.ts}` (or under `apps/web/src/server/host/in-process/` until extracted)

Modified:
- `apps/web/src/components/layout/sidebar-workspace-section.tsx`
- `apps/web/src/server/host/protocol.ts` — add 6 new methods
- `apps/web/src/server/host/in-process/index.ts`
- `apps/host/.env.example` + README — note `sshpass` requirement + `VIBE_CICD_SECRET_KEY`
- `drizzle/` — generated migration
- `package.json` — add `yaml` (parser/serializer); confirm a Monaco wrapper exists or add `@monaco-editor/react`

Rough total: ~17 new backend/lib files, ~11 components, 4 new DB tables, 6 host methods, 1 crypto utility, 1 YAML pipeline (parse + validate + serialize) shared client/server.
