# CI/CD Runner — Move to Host + Outbox Pattern (VIBE-145)

> **Status:** Draft v1 for review. Plan-only — open questions in §9 must be
> resolved before coding starts.

## 1. Goal

Take the CI/CD runner that today executes inside `apps/web` and move it
to `apps/host`, mirroring the agent-event refactor in VIBE-71. After this
change:

- A web-app restart never kills an in-flight CI/CD run.
- `apps/host` is the source of truth for run + step lifecycle state.
- Web's Postgres tables (`cicd_runs`, `cicd_step_runs`) become a
  read-replica updated by an **event outbox** drained from host SQLite
  to a new `/api/v1/internal/ci-cd-events/ingest` endpoint.
- Web stays the source of truth for the *configuration* surface
  (`cicd_workflows`, `cicd_ssh_credentials`) — host never decrypts
  secrets and never authors workflows.

Non-goals for this ticket: changing the YAML spec, adding new step
types, multi-host scheduling, push-on-commit triggers, parallel runs.

## 2. Today vs. target

### 2.1 What lives where today

| Concern                  | File                                                       | Process |
| ------------------------ | ---------------------------------------------------------- | ------- |
| Run orchestration loop   | `apps/web/src/server/ci-cd/run-orchestrator.ts`            | web     |
| Step execution (tmux/ssh)| `apps/web/src/server/ci-cd/host.ts`                        | web     |
| Stuck-run reconciler     | `apps/web/src/server/ci-cd/reconciler.ts`                  | web     |
| Run/step DB writes       | `apps/web/src/server/ci-cd/repository.ts`                  | web     |
| SSH-credential decryption| `apps/web/src/server/ci-cd/ssh-credential.service.ts`      | web     |
| Workflow CRUD            | `apps/web/src/server/ci-cd/workflow.service.ts`            | web     |
| Trigger API              | `apps/web/src/app/api/v1/ci-cd/workflows/[id]/runs/route.ts` | web   |
| Step-log SSE             | `apps/web/src/app/api/v1/ci-cd/runs/[id]/steps/[stepRunId]/stream/route.ts` | web (tails local file) |

The orchestrator runs in-process: the trigger route fires
`void runOrchestrator({...})` and immediately returns. A web restart
kills the detached promise; the boot-time reconciler then flips every
`pending`/`running` row to `failed` — the run is lost, not resumed.

### 2.2 Target architecture

```
┌────────┐ HTTP  ┌──────────┐  agent-link WS   ┌────────────────┐
│Browser │──────▶│ Web Next │ ◀───── RPC ────▶ │  Host Service  │
│ (xterm)│ ◀─SSE─│ (apps/web)│                  │  (apps/host)   │
└────────┘       └──────────┘ ◀── stream ────  └────────────────┘
                      │                                │
                      ▼                                ▼
                ┌──────────┐                    ┌───────────────┐
                │ Postgres │ ◀── ingest POST ── │ Host SQLite   │
                │ (mirror) │                    │ (source of    │
                └──────────┘                    │  truth)       │
                                                └───────────────┘
                                                tmux + git + ssh
                                                + step logs
```

Web's responsibilities stay the same on the **request path** (trigger,
cancel, delete, fetch run detail, stream step log). Internally, every
host-touching action becomes an RPC into the host, every state change
flows back to web as an outbox event.

## 3. Outbox event shape

Modelled on `apps/host/src/db/agent-events.repository.ts`. One event
per run/step transition. Payloads are small JSON blobs; the receiver is
idempotent on `(event_id)` and tolerant of out-of-order arrival (host
emits monotonic `seq` per run so web can detect gaps but doesn't have
to ask for replay — relay retries on its own).

```ts
// packages/host-protocol/src/schemas/ci-cd-events.ts (new)
type CicdEventEnvelope = {
  eventId: string;            // host UUID, primary key for dedupe
  runId: string;              // joins to cicd_runs in PG
  seq: number;                // per-run monotonic
  createdAt: number;          // host clock, ms
  payload: CicdEventPayload;
};

type CicdEventPayload =
  | { kind: "run_started";    worktreePath: string; startedAt: number }
  | { kind: "step_started";   stepRunId: string; tmuxSessionName: string;
                              logPath: string; startedAt: number }
  | { kind: "step_finished";  stepRunId: string; status: CicdStepStatus;
                              exitCode: number | null; logOffset: number;
                              finishedAt: number }
  | { kind: "run_finished";   status: CicdRunStatus; exitCode: number | null;
                              filesChanged: number; commitSha: string | null;
                              finishedAt: number };
```

CicdStepStatus/CicdRunStatus mirror today's PG enums (no schema change).

## 4. Host SQLite additions

Append-only migration in `apps/host/src/db/migrations.ts`:

```sql
CREATE TABLE cicd_run_state (
  run_id           TEXT PRIMARY KEY,        -- matches cicd_runs.id in PG
  workflow_name    TEXT NOT NULL,           -- for the auto-commit message
  worktree_path    TEXT,                    -- NULL until ensureWorktree returns
  repo_path        TEXT NOT NULL,
  base_branch      TEXT NOT NULL,
  status           TEXT NOT NULL,           -- pending|running|success|failed|cancelled
  exit_code        INTEGER,
  files_changed    INTEGER,
  commit_sha       TEXT,
  started_at       INTEGER,
  finished_at      INTEGER,
  cancel_requested INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE cicd_step_state (
  step_run_id        TEXT PRIMARY KEY,      -- matches cicd_step_runs.id in PG
  run_id             TEXT NOT NULL REFERENCES cicd_run_state(run_id) ON DELETE CASCADE,
  step_index         INTEGER NOT NULL,
  type               TEXT NOT NULL,          -- 'script' | 'ssh'
  name               TEXT NOT NULL,
  status             TEXT NOT NULL,
  exit_code          INTEGER,
  tmux_session_name  TEXT,
  log_path           TEXT,
  log_offset         INTEGER NOT NULL DEFAULT 0,
  started_at         INTEGER,
  finished_at        INTEGER,
  -- frozen step JSON so the host doesn't need to re-fetch the workflow on reattach
  step_json          TEXT NOT NULL
);

CREATE TABLE cicd_event_outbox (
  event_id     TEXT PRIMARY KEY,
  run_id       TEXT NOT NULL,
  seq          INTEGER NOT NULL,
  payload      TEXT NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,
  next_attempt INTEGER NOT NULL,
  last_error   TEXT,
  UNIQUE (run_id, seq)
);
CREATE INDEX idx_cicd_outbox_due ON cicd_event_outbox(next_attempt);
```

Every state transition wraps `UPDATE cicd_run_state|cicd_step_state` +
`INSERT cicd_event_outbox` in a single SQLite transaction so the
outbox can't fall out of sync with local state (same invariant
agent-events has today).

## 5. New host RPC surface

Added to `packages/host-protocol` and dispatched in `apps/host/src/agent-client.ts`
(the same WS path the agent uses):

```ts
// All RPCs are fire-then-stream — the response only confirms the run
// was registered; lifecycle continues via outbox events.
cicd.startRun({
  runId: string;
  repoPath: string;
  workflowName: string;
  baseBranch: string;
  steps: Array<
    | { kind: "script"; stepRunId: string; index: number; name: string;
        script: string; workingDir?: string; env?: Record<string,string>;
        continueOnError: boolean }
    | { kind: "ssh"; stepRunId: string; index: number; name: string;
        script: string; workingDir?: string; env?: Record<string,string>;
        continueOnError: boolean;
        credential: { host: string; port: number; user: string;
                      authType: "key"|"password"; secret: string } }
  >;
}): Promise<{ accepted: true }>

cicd.cancelRun({ runId: string }): Promise<{ accepted: true }>
cicd.removeWorktree({ runId: string; repoPath: string;
                       worktreePath: string }): Promise<void>
```

**Why bundle steps into `startRun`** instead of one RPC per step: the
orchestrator state machine moves to the host, so the host needs the
ordered step list up front. It also means the credential set travels
once (web decrypts everything at trigger time and ships it). Host wipes
secrets from memory + tempfiles on run finalize.

**Step-log streaming** keeps the existing `terminal-output` host
stream (already wired in `apps/host/src/streaming/`) — web's
`streamCiCdStep` resolves to a subscription on that stream by
`logPath`. No new stream kind needed.

## 6. Web ingest endpoint

New: `apps/web/src/app/api/v1/internal/ci-cd-events/ingest/route.ts`.

Same shape as the agent-events ingest:

```ts
POST  body: { batch: CicdEventEnvelope[] }
resp:        { accepted: string[] }   // eventIds web durably persisted
auth:        Bearer <VIBE_HOST_KEY> (same per-host plaintext key)
```

Per event, in a single transaction:

1. INSERT INTO `cicd_event_log (event_id, run_id, seq, payload)` ON CONFLICT DO NOTHING.
2. Switch on `payload.kind` to update `cicd_runs` / `cicd_step_runs`:
   - `run_started`     → set `status='running'`, `worktreePath`, `startedAt`
   - `step_started`    → set step `status='running'`, `tmuxSessionName`, `logPath`, `startedAt`
   - `step_finished`   → set step terminal status + exitCode + logOffset + finishedAt
   - `run_finished`    → set run terminal status + exitCode + filesChanged + commitSha + finishedAt
3. Authorise the host: every event's `runId` must resolve to a `cicd_runs.hostId === authHostId` row, else `403` (matches the agent-event check).
4. Broadcast on the existing in-process event bus so the run-detail page's
   SSE / WS subscribers see the change without polling.

A `cicd_event_log` table is added on the web side too — pure idempotency
ledger, not user-facing. Helps debugging when payloads disagree with the
row state.

## 7. Lifecycle (end-to-end)

```
[web] POST /ci-cd/workflows/:id/runs
  ├─ parse + validate spec snapshot
  ├─ INSERT cicd_runs row (status='pending', hostId=currentHostId())
  ├─ INSERT cicd_step_runs rows (status='pending')
  ├─ resolveCredential() for every `ssh` step (decrypt with VIBE_CICD_SECRET_KEY)
  └─ RPC cicd.startRun(...)        ← over agent-link WS to host

[host] cicd.startRun handler
  ├─ INSERT cicd_run_state + cicd_step_state rows in SQLite
  ├─ spawn a new CicdRunController in-process
  └─ return { accepted: true } to web

[host] CicdRunController
  ├─ ensureCiCdWorktree() (git worktree add origin/<baseBranch>)
  │     └─ outbox event: run_started
  ├─ for each step in order:
  │     ├─ outbox event: step_started
  │     ├─ spawn tmux session that runs the script (or ssh) with an exit-sentinel
  │     ├─ tail the per-step log file (no-op subscribers — readers connect later)
  │     ├─ poll exit sentinel / tmux death
  │     ├─ outbox event: step_finished
  │     └─ break loop if non-zero & !continueOnError
  ├─ finalizeCiCdRun() (auto-commit if successful + files changed)
  └─ outbox event: run_finished
     └─ web’s ingest endpoint flips the run row to terminal status

[host] outbox relay (reuses startOutboxRelay pattern)
  ├─ every tick: SELECT due rows, POST to ingest endpoint, ack accepted, defer on error
  └─ no-op when web is unreachable — events stay queued in SQLite
```

Cancellation:
- `POST /ci-cd/runs/:id/cancel` → web flips `cicd_runs.status='cancelled'`
  optimistically (so the UI updates instantly) → RPC `cicd.cancelRun({runId})`.
- Host marks `cancel_requested=1`. Controller's between-step check sees it,
  kills the currently-running tmux, marks remaining steps `cancelled`,
  emits a `run_finished` event with `status='cancelled'`.

Delete:
- `DELETE /ci-cd/runs/:id` → web (after the row is terminal) RPCs
  `cicd.removeWorktree({...})` then deletes the PG row. SQLite rows are
  cascade-deleted at the same time (web ingest can include a
  `kind: "run_deleted"` event, or web invokes a host RPC that wipes
  SQLite — §9 Q4 picks the design).

## 8. Host reconciler

Replaces `apps/web/src/server/ci-cd/reconciler.ts` (which gets deleted
at the end of the migration). Runs on host boot, before serving any
RPCs:

1. `SELECT * FROM cicd_run_state WHERE status IN ('pending','running')`.
2. For each:
   - If tmux session for the *active* step still exists → re-tail its
     log file, restart the exit-poll, leave run `running`.
   - If tmux is gone but the worktree exists → emit
     `step_finished{status:'failed', exitCode:137}` for the dangling
     step, then `run_finished{status:'failed'}`.
   - If neither tmux nor worktree exists → `run_finished{status:'failed'}`.
3. The relay then drains the catch-up events to web's ingest endpoint.

Web's boot-time reconciler is *removed*. If the host is down, runs
sit in `pending`/`running` until the host comes back and catches up —
which matches the agent-event behaviour and avoids racing two
reconcilers writing the same rows.

## 9. Open questions

1. **Does the host need read access to `cicd_workflows.spec`?** Today the
   orchestrator parses the spec snapshot from the trigger payload, so
   no. Recommendation: keep the host stateless about workflows — web
   always ships the parsed step list in `cicd.startRun`.
2. **Where do SSH credentials live?** Web stays the only process with
   `VIBE_CICD_SECRET_KEY`. Plaintext travels in the RPC payload and
   never lands in host SQLite. Risk: WS payload contains plaintext;
   mitigated by TLS + per-host auth (same trust boundary the agent
   prompt already crosses). Confirm: acceptable?
3. **Do we keep `cicd_runs` / `cicd_step_runs` in Postgres at all?** Yes
   — recommendation: web stays the read store the UI talks to, host
   feeds it via ingest. Two-store design but matches VIBE-71. Alternative
   (single-store) would require the run-detail API to call the host on
   every read, which is heavier and breaks during host downtime.
4. **Run delete: explicit RPC or event?** Two paths to keep SQLite +
   worktree clean: (a) web RPCs `cicd.removeWorktree+cicd.deleteState`
   when the user clicks Delete; (b) web emits a `runDeleted` ingest
   event that *web* writes (skipping host). Recommendation: (a) — Delete
   is a user-initiated action that already blocks on `host.removeCiCdWorktree`
   today, so we keep the round-trip.
5. **What happens if a step's tmux dies mid-run *and* host restarts
   before the exit-poll noticed?** The reconciler must emit a
   `step_finished` even though it never observed the live exit. Pick
   either: synthesise `exitCode=137` (consistent with the existing
   "tmux gone" branch) or `null` (signals "unknown"). Recommendation:
   `137`, matches today's behaviour.
6. **Web → host RPC for the trigger has to happen *after* the PG rows
   exist**, because the host references those ids back. What if the RPC
   fails (host unreachable)? Recommendation: the trigger route catches
   it, flips the run row to `failed` with an explanatory `commitSha=null`
   + a synthetic `step_finished` for step 0, and returns 503. The web
   user retries.
7. **Outbox idempotency cap.** Web should reject batches > 500 events
   (already the cap on `AgentEventIngestRequestSchema`). For CI/CD a run
   produces ~2N+2 events; even a 50-step run is ~100 events. 500 is
   plenty.
8. **Do we need backpressure on the host SQLite for large step logs?**
   Logs are tailed via `tail -f`, not stored in SQLite — only the
   `logOffset` is bumped in the `step_finished` payload. No
   backpressure risk.

## 10. Phased rollout

Each phase ships independently. Web keeps booting and the CI/CD UI keeps
working throughout (under a feature flag `CICD_RUN_ON_HOST=true|false`).

### Phase H1 — Protocol + schema (no behaviour change)
- Add `packages/host-protocol/src/schemas/ci-cd-events.ts` (envelope,
  payload union, ingest req/resp).
- Add `packages/host-protocol/src/schemas/ci-cd-rpc.ts` (`startRun`,
  `cancelRun`, `removeWorktree` request/response schemas).
- Add SQLite migration #2 in `apps/host/src/db/migrations.ts`.
- Add ingest endpoint stub in
  `apps/web/src/app/api/v1/internal/ci-cd-events/ingest/route.ts`
  (returns `accepted: []` so the relay can dial it without 404s).
- No host runtime changes yet; web still owns the orchestrator.

### Phase H2 — Host runtime
- New `apps/host/src/ci-cd/`:
  - `repository.ts` — SQLite CRUD for `cicd_run_state` /
    `cicd_step_state` / `cicd_event_outbox` with atomic state-change +
    outbox-append helpers.
  - `step-executor.ts` — port of `host.ts`'s script+ssh tmux logic. New
    home for the credential-tempfile lifecycle.
  - `run-controller.ts` — analogue of agent `RunController`: one per
    active run, owns step loop + exit-poll + cancellation flag.
  - `runtime.ts` — composition root, `Map<runId, CicdRunController>`,
    `startRun()` / `cancelRun()` entry points.
  - `reconciler.ts` — boot-time reattach of non-terminal runs.
- Wire `cicd.*` RPC handlers in `apps/host/src/agent-client.ts`.

### Phase H3 — Outbox relay extension
- Extend `apps/host/src/outbox/relay.ts` (or add a sibling relay) to
  drain `cicd_event_outbox` to the new ingest endpoint. Same retry/defer
  semantics as the agent-event relay.
- Host boots both relays in `apps/host/src/index.ts`.

### Phase H4 — Web side flips behind feature flag
- Implement the ingest handler logic (the route stub from H1 gains real
  effect).
- New `apps/web/src/server/ci-cd/host-trigger.ts`: builds the
  `cicd.startRun` payload (resolves credentials, packs the step list)
  and invokes the WS RPC via `getHostClient()`.
- `triggerRun` in `run.service.ts` branches on `CICD_RUN_ON_HOST`:
  - `true`: call `host-trigger.ts`, return the row.
  - `false`: keep `void runOrchestrator({...})` (legacy path).
- `cancelRun` + `deleteRun` gain the same branch.
- Step-log SSE keeps using `host.streamCiCdStep` — host already exposes
  `terminal-output` streaming; behind the flag the implementation
  resolves to a host-stream subscription instead of a local
  `tail -f`.

### Phase H5 — Cleanup
- Flip the flag to `true` in defaults; verify a multi-step run survives
  a web restart end-to-end.
- Delete `apps/web/src/server/ci-cd/{host.ts,run-orchestrator.ts,reconciler.ts}`.
- Remove the boot-time `reconcileStuckCiCdRuns()` call.
- Drop `ensureCiCdWorktree` / `startCiCdStep` / `waitCiCdStep` /
  `finalizeCiCdRun` from `HostClient` (the protocol surface), keeping only:
  - `cicdStartRun(payload)` (the new RPC)
  - `cicdCancelRun(runId)`
  - `cicdRemoveWorktree(...)`
  - `streamCiCdStep(stepRunId, logPath, signal)` (now backed by the
    host terminal-output stream)

## 11. Files touched (estimate)

**New**
- `packages/host-protocol/src/schemas/ci-cd-events.ts`
- `packages/host-protocol/src/schemas/ci-cd-rpc.ts`
- `apps/host/src/ci-cd/{repository.ts, step-executor.ts,
   run-controller.ts, runtime.ts, reconciler.ts}`
- `apps/host/src/outbox/cicd-relay.ts` (or extend `relay.ts`)
- `apps/web/src/app/api/v1/internal/ci-cd-events/ingest/route.ts`
- `apps/web/src/server/ci-cd/ingest.ts` (authn + idempotent upsert)
- `apps/web/src/server/ci-cd/host-trigger.ts`
- `apps/web/src/lib/db/schema/ci-cd.ts` — add `cicd_event_log` table

**Modified**
- `apps/host/src/db/migrations.ts` — migration #2
- `apps/host/src/index.ts` — boot the cicd relay + reconciler
- `apps/host/src/agent-client.ts` — dispatch `cicd.*` RPCs
- `apps/web/src/server/host/protocol.ts` — swap fine-grained CI/CD
  methods for the bundled `cicdStartRun` / `cicdCancelRun` (H5)
- `apps/web/src/server/host/in-process.ts` + `ws-rpc.ts` — wire the
  new methods through the two transports
- `apps/web/src/server/ci-cd/run.service.ts` — feature-flag branch
- `drizzle/` — generated migration for `cicd_event_log`

**Deleted (Phase H5)**
- `apps/web/src/server/ci-cd/host.ts`
- `apps/web/src/server/ci-cd/run-orchestrator.ts`
- `apps/web/src/server/ci-cd/reconciler.ts`

## 12. Risks

1. **Two-store drift.** Postgres and SQLite are kept in sync only by
   the outbox. A long web outage queues hundreds of events on the host;
   we already proved this works for agent events, but verify on a
   killing-test (web down for 10m mid-run).
2. **RPC reliability.** `cicd.startRun` carries plaintext credentials.
   If the WS reconnects mid-handshake we must NOT retry the RPC blindly
   — the host's `cicd_run_state` insert is the dedupe key (PRIMARY KEY
   on `run_id`). Add a "second `startRun` for the same `run_id` returns
   `accepted: true` with a no-op" guarantee.
3. **Credential lifetime on host.** Tempfiles must be deleted on step
   finalize *and* on host crash recovery. The reconciler should sweep
   `/tmp/vibe-ci-keys/<runId>/` for any `runId` not present in
   `cicd_run_state`.
4. **Reconciler ↔ relay ordering.** On host boot the reconciler emits
   `run_finished` events for orphans before the runtime accepts new
   RPCs. The relay must be started *after* the reconciler enqueues those
   events so web sees the orphan cleanup before any new run starts.
5. **`cicd_runs.hostId` vs. active host.** The trigger pins `hostId` at
   create time. If that host is disconnected when the RPC is attempted,
   the route fails fast (see Q6). We don't reassign a run to a different
   host on retry — the user re-triggers.
