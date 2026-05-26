import {
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { hosts } from "./hosts";
import { users } from "./users";

export const installJobMethodEnum = pgEnum("install_job_method", [
  "process",
  "service",
  "docker",
]);

export const installJobStatusEnum = pgEnum("install_job_status", [
  "pending",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);

export const installJobLogStreamEnum = pgEnum("install_job_log_stream", [
  "stdout",
  "stderr",
  "system",
]);

export const installJobs = pgTable("install_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  hostId: uuid("host_id")
    .notNull()
    .references(() => hosts.id, { onDelete: "cascade" }),
  // User who kicked off the install. Kept for audit; nullable so the row
  // survives the user being deleted (we still want the host's history).
  createdBy: uuid("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  method: installJobMethodEnum("method").notNull(),
  status: installJobStatusEnum("status").notNull().default("pending"),
  // Method-specific options the user picked in the wizard (e.g. dataDir,
  // autostart, dockerImage). Frozen at job-creation time so re-runs after
  // a crash use the original choices.
  options: jsonb("options"),
  // OS pid for `process`/`service` strategies, container id for `docker`.
  // Lets the manager re-attach (or send SIGTERM) after the web app
  // restarts mid-job.
  childPid: text("child_pid"),
  error: text("error"),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const installJobLogs = pgTable("install_job_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id")
    .notNull()
    .references(() => installJobs.id, { onDelete: "cascade" }),
  stream: installJobLogStreamEnum("stream").notNull(),
  data: text("data").notNull(),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export type InstallJob = typeof installJobs.$inferSelect;
export type NewInstallJob = typeof installJobs.$inferInsert;
export type InstallJobLog = typeof installJobLogs.$inferSelect;
export type NewInstallJobLog = typeof installJobLogs.$inferInsert;
