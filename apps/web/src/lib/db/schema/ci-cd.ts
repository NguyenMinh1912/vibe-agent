import {
  bigint,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { hosts } from "./hosts";
import { projects } from "./projects";
import { users } from "./users";

export const cicdRunStatusEnum = pgEnum("cicd_run_status", [
  "pending",
  "running",
  "success",
  "failed",
  "cancelled",
]);

export const cicdStepStatusEnum = pgEnum("cicd_step_status", [
  "pending",
  "running",
  "success",
  "failed",
  "skipped",
  "cancelled",
]);

export const cicdSshAuthTypeEnum = pgEnum("cicd_ssh_auth_type", [
  "key",
  "password",
]);

export const cicdWorkflows = pgTable(
  "cicd_workflows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    // Mirrors the top-level `name:` in the YAML spec. Denormalized so we
    // can sort/filter without parsing every row.
    name: text("name").notNull(),
    // Canonical YAML the user authored. Parsed + validated on read.
    // Authoring view (form vs YAML editor) round-trips through this string.
    spec: text("spec").notNull(),
    // Bumped only when the spec schema gains a backwards-incompatible
    // shape. Lets us migrate old rows in place rather than failing parse.
    specVersion: integer("spec_version").notNull().default(1),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cicd_workflows_project_name_unique").on(
      table.projectId,
      table.name,
    ),
  ],
);

export const cicdRuns = pgTable("cicd_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowId: uuid("workflow_id")
    .notNull()
    .references(() => cicdWorkflows.id, { onDelete: "cascade" }),
  status: cicdRunStatusEnum("status").notNull().default("pending"),
  // Resolved at trigger time from spec.branch. Stored so a later spec edit
  // doesn't rewrite history.
  branchName: text("branch_name").notNull(),
  worktreePath: text("worktree_path").notNull(),
  hostId: uuid("host_id").references(() => hosts.id, { onDelete: "set null" }),
  // Exit code of the first failed step, or 0 if every attempted step passed.
  exitCode: integer("exit_code"),
  // sha of the auto-commit on the run's branch, if any files changed and the
  // run finished successfully (see Q2 in the plan).
  commitSha: text("commit_sha"),
  filesChanged: integer("files_changed"),
  // Frozen YAML at trigger time. Future spec edits do not retroactively
  // change what this run was supposed to do.
  specSnapshot: text("spec_snapshot").notNull(),
  triggeredBy: uuid("triggered_by").references(() => users.id, {
    onDelete: "set null",
  }),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const cicdStepRuns = pgTable(
  "cicd_step_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => cicdRuns.id, { onDelete: "cascade" }),
    stepIndex: integer("step_index").notNull(),
    // Derived from `sha1(name + index)` server-side at run start. Lets the
    // UI key React lists across re-renders; not stable across renames.
    stepId: text("step_id").notNull(),
    // 'script' | 'ssh' — discriminator copied from the parsed spec.
    type: text("type").notNull(),
    name: text("name").notNull(),
    status: cicdStepStatusEnum("status").notNull().default("pending"),
    exitCode: integer("exit_code"),
    processName: text("process_name"),
    logPath: text("log_path"),
    // Bytes already streamed to subscribed clients. Used for SSE replay on
    // reconnect, mirroring `session_agent_events`'s offset pattern.
    logOffset: bigint("log_offset", { mode: "number" }).notNull().default(0),
    // Structured payload a step strategy may return — surfaced by the
    // run-detail UI and consumed by downstream `condition` / promotion
    // steps. Null when the step kind doesn't produce a payload.
    // Examples: agent → { turns, stopReason, resultText, isError };
    // http → { status, ok, elapsedMs }.
    output: jsonb("output"),
    /**
     * Phase the step belongs to:
     *   - 'main': normal step, part of the DAG.
     *   - 'post': always-runs-after step (cleanup / notifications).
     * Post-phase failures don't change the run's terminal status —
     * the UI groups them under a separate "Post" header.
     */
    phase: text("phase").notNull().default("main"),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
  },
  (table) => [
    uniqueIndex("cicd_step_runs_run_index_unique").on(
      table.runId,
      table.stepIndex,
    ),
  ],
);

export const cicdSshCredentials = pgTable(
  "cicd_ssh_credentials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    // Workflows reference credentials by this name. Unique within the
    // project so the YAML doesn't have to know about uuids.
    name: text("name").notNull(),
    host: text("host").notNull(),
    port: integer("port").notNull().default(22),
    user: text("user").notNull(),
    authType: cicdSshAuthTypeEnum("auth_type").notNull(),
    // AES-256-GCM ciphertext of the private key (authType=key) or password
    // (authType=password). Never logged. Decrypted in-memory only at run
    // execution time.
    secretCipher: text("secret_cipher").notNull(),
    secretNonce: text("secret_nonce").notNull(),
    // Optional convenience field — public key fingerprint shown to the user
    // for sanity-checking which key is stored.
    fingerprint: text("fingerprint"),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cicd_ssh_credentials_project_name_unique").on(
      table.projectId,
      table.name,
    ),
  ],
);

// Idempotency ledger written by the internal CI/CD events ingest endpoint
// (host outbox relay → web). Pure debugging + dedupe surface: the actual
// run / step state lives on `cicd_runs` / `cicd_step_runs`. No FK to
// `cicd_runs` so a deleted run leaves the log intact for incident review;
// cascade only on the host that produced the events.
export const cicdEventLog = pgTable(
  "cicd_event_log",
  {
    eventId: text("event_id").primaryKey(),
    runId: uuid("run_id").notNull(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => hosts.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cicd_event_log_run_seq_unique").on(table.runId, table.seq),
    index("cicd_event_log_run_id_idx").on(table.runId),
  ],
);

export type CicdWorkflow = typeof cicdWorkflows.$inferSelect;
export type NewCicdWorkflow = typeof cicdWorkflows.$inferInsert;
export type CicdRun = typeof cicdRuns.$inferSelect;
export type NewCicdRun = typeof cicdRuns.$inferInsert;
export type CicdStepRun = typeof cicdStepRuns.$inferSelect;
export type NewCicdStepRun = typeof cicdStepRuns.$inferInsert;
export type CicdSshCredential = typeof cicdSshCredentials.$inferSelect;
export type NewCicdSshCredential = typeof cicdSshCredentials.$inferInsert;
export type CicdEventLogEntry = typeof cicdEventLog.$inferSelect;
export type NewCicdEventLogEntry = typeof cicdEventLog.$inferInsert;
