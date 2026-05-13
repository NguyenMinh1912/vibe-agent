import "server-only";

import { and, asc, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  cicdRuns,
  cicdSshCredentials,
  cicdStepRuns,
  cicdWorkflows,
  type CicdRun,
  type CicdSshCredential,
  type CicdStepRun,
  type CicdWorkflow,
  type NewCicdRun,
  type NewCicdSshCredential,
  type NewCicdStepRun,
  type NewCicdWorkflow,
} from "@/lib/db/schema/ci-cd";

// ---- Workflows ----------------------------------------------------------

export async function listWorkflowsByProject(
  projectId: string,
): Promise<CicdWorkflow[]> {
  return db
    .select()
    .from(cicdWorkflows)
    .where(eq(cicdWorkflows.projectId, projectId))
    .orderBy(asc(cicdWorkflows.name));
}

export async function findWorkflowById(
  id: string,
): Promise<CicdWorkflow | null> {
  const [row] = await db
    .select()
    .from(cicdWorkflows)
    .where(eq(cicdWorkflows.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertWorkflow(
  data: NewCicdWorkflow,
): Promise<CicdWorkflow> {
  const [row] = await db.insert(cicdWorkflows).values(data).returning();
  if (!row) throw new Error("Failed to insert workflow");
  return row;
}

export async function updateWorkflow(
  id: string,
  data: Partial<NewCicdWorkflow>,
): Promise<CicdWorkflow | null> {
  const [row] = await db
    .update(cicdWorkflows)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(cicdWorkflows.id, id))
    .returning();
  return row ?? null;
}

export async function deleteWorkflow(id: string): Promise<void> {
  await db.delete(cicdWorkflows).where(eq(cicdWorkflows.id, id));
}

// ---- Runs ---------------------------------------------------------------

export async function listRunsByWorkflow(
  workflowId: string,
  limit = 50,
): Promise<CicdRun[]> {
  return db
    .select()
    .from(cicdRuns)
    .where(eq(cicdRuns.workflowId, workflowId))
    .orderBy(desc(cicdRuns.createdAt))
    .limit(limit);
}

export async function findLatestRunByWorkflow(
  workflowId: string,
): Promise<CicdRun | null> {
  const [row] = await db
    .select()
    .from(cicdRuns)
    .where(eq(cicdRuns.workflowId, workflowId))
    .orderBy(desc(cicdRuns.createdAt))
    .limit(1);
  return row ?? null;
}

export async function listNonTerminalRuns(): Promise<CicdRun[]> {
  return db
    .select()
    .from(cicdRuns)
    .where(inArray(cicdRuns.status, ["pending", "running"]));
}

export async function findRunById(id: string): Promise<CicdRun | null> {
  const [row] = await db
    .select()
    .from(cicdRuns)
    .where(eq(cicdRuns.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertRun(data: NewCicdRun): Promise<CicdRun> {
  const [row] = await db.insert(cicdRuns).values(data).returning();
  if (!row) throw new Error("Failed to insert run");
  return row;
}

export async function updateRun(
  id: string,
  data: Partial<NewCicdRun>,
): Promise<CicdRun | null> {
  const [row] = await db
    .update(cicdRuns)
    .set(data)
    .where(eq(cicdRuns.id, id))
    .returning();
  return row ?? null;
}

export async function deleteRun(id: string): Promise<void> {
  await db.delete(cicdRuns).where(eq(cicdRuns.id, id));
}

// ---- Step runs ----------------------------------------------------------

export async function insertStepRun(
  data: NewCicdStepRun,
): Promise<CicdStepRun> {
  const [row] = await db.insert(cicdStepRuns).values(data).returning();
  if (!row) throw new Error("Failed to insert step run");
  return row;
}

export async function updateStepRun(
  id: string,
  data: Partial<NewCicdStepRun>,
): Promise<CicdStepRun | null> {
  const [row] = await db
    .update(cicdStepRuns)
    .set(data)
    .where(eq(cicdStepRuns.id, id))
    .returning();
  return row ?? null;
}

export async function listStepRunsByRun(
  runId: string,
): Promise<CicdStepRun[]> {
  return db
    .select()
    .from(cicdStepRuns)
    .where(eq(cicdStepRuns.runId, runId))
    .orderBy(asc(cicdStepRuns.stepIndex));
}

export async function findStepRun(
  runId: string,
  stepRunId: string,
): Promise<CicdStepRun | null> {
  const [row] = await db
    .select()
    .from(cicdStepRuns)
    .where(and(eq(cicdStepRuns.runId, runId), eq(cicdStepRuns.id, stepRunId)))
    .limit(1);
  return row ?? null;
}

// ---- SSH credentials ----------------------------------------------------

export async function listSshCredentialsByProject(
  projectId: string,
): Promise<CicdSshCredential[]> {
  return db
    .select()
    .from(cicdSshCredentials)
    .where(eq(cicdSshCredentials.projectId, projectId))
    .orderBy(asc(cicdSshCredentials.name));
}

export async function findSshCredentialById(
  id: string,
): Promise<CicdSshCredential | null> {
  const [row] = await db
    .select()
    .from(cicdSshCredentials)
    .where(eq(cicdSshCredentials.id, id))
    .limit(1);
  return row ?? null;
}

export async function findSshCredentialByName(
  projectId: string,
  name: string,
): Promise<CicdSshCredential | null> {
  const [row] = await db
    .select()
    .from(cicdSshCredentials)
    .where(
      and(
        eq(cicdSshCredentials.projectId, projectId),
        eq(cicdSshCredentials.name, name),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertSshCredential(
  data: NewCicdSshCredential,
): Promise<CicdSshCredential> {
  const [row] = await db.insert(cicdSshCredentials).values(data).returning();
  if (!row) throw new Error("Failed to insert SSH credential");
  return row;
}

export async function updateSshCredential(
  id: string,
  data: Partial<NewCicdSshCredential>,
): Promise<CicdSshCredential | null> {
  const [row] = await db
    .update(cicdSshCredentials)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(cicdSshCredentials.id, id))
    .returning();
  return row ?? null;
}

export async function deleteSshCredential(id: string): Promise<void> {
  await db.delete(cicdSshCredentials).where(eq(cicdSshCredentials.id, id));
}
