import "server-only";

import { asc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  installJobLogs,
  installJobs,
  type InstallJob,
  type InstallJobLog,
  type NewInstallJob,
  type NewInstallJobLog,
} from "@/lib/db/schema/install-jobs";
import type {
  InstallJobDTO,
  InstallJobStatus,
  InstallLogStream,
  InstallMethod,
  InstallOptions,
} from "@/lib/validations/install-job-schema";

export function toInstallJobDTO(row: InstallJob): InstallJobDTO {
  return {
    id: row.id,
    hostId: row.hostId,
    method: row.method as InstallMethod,
    status: row.status as InstallJobStatus,
    options: (row.options as InstallOptions | null) ?? null,
    childPid: row.childPid ?? null,
    error: row.error ?? null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function insertInstallJob(
  input: NewInstallJob,
): Promise<InstallJob> {
  const [row] = await db.insert(installJobs).values(input).returning();
  if (!row) throw new Error("Failed to insert install_jobs row");
  return row;
}

export async function findInstallJobById(
  id: string,
): Promise<InstallJob | null> {
  const [row] = await db
    .select()
    .from(installJobs)
    .where(eq(installJobs.id, id))
    .limit(1);
  return row ?? null;
}

export async function updateInstallJob(
  id: string,
  patch: Partial<{
    status: InstallJobStatus;
    childPid: string | null;
    error: string | null;
    startedAt: Date | null;
    finishedAt: Date | null;
  }>,
): Promise<InstallJob | null> {
  const [row] = await db
    .update(installJobs)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(installJobs.id, id))
    .returning();
  return row ?? null;
}

export async function appendInstallJobLog(
  input: NewInstallJobLog,
): Promise<void> {
  await db.insert(installJobLogs).values(input);
}

export async function listInstallJobLogs(
  jobId: string,
): Promise<InstallJobLog[]> {
  return db
    .select()
    .from(installJobLogs)
    .where(eq(installJobLogs.jobId, jobId))
    .orderBy(asc(installJobLogs.timestamp));
}

export type LogStream = InstallLogStream;
