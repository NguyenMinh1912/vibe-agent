import "server-only";

import { count, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  projects,
  type NewProject,
  type Project,
} from "@/lib/db/schema/projects";
import type { AccessibleProjectScope } from "@/server/auth/access";

export async function listProjectsPage({
  page,
  pageSize,
  scope,
}: {
  page: number;
  pageSize: number;
  scope: AccessibleProjectScope;
}): Promise<{ items: Project[]; total: number }> {
  if (scope !== "all" && scope.length === 0) {
    return { items: [], total: 0 };
  }
  const where = scope === "all" ? undefined : inArray(projects.id, scope);
  const offset = (page - 1) * pageSize;
  const baseList = db.select().from(projects);
  const baseCount = db.select({ value: count() }).from(projects);
  const [items, totalRows] = await Promise.all([
    (where ? baseList.where(where) : baseList)
      .orderBy(desc(projects.createdAt))
      .limit(pageSize)
      .offset(offset),
    where ? baseCount.where(where) : baseCount,
  ]);
  return { items, total: totalRows[0]?.value ?? 0 };
}

export async function insertProject(data: NewProject): Promise<Project> {
  const [row] = await db.insert(projects).values(data).returning();
  if (!row) throw new Error("Failed to insert project");
  return row;
}

export async function findProjectById(id: string): Promise<Project | null> {
  const [row] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .limit(1);
  return row ?? null;
}

export async function findProjectByKey(key: string): Promise<Project | null> {
  const [row] = await db
    .select()
    .from(projects)
    .where(eq(projects.key, key))
    .limit(1);
  return row ?? null;
}

export async function updateProject(
  id: string,
  patch: Partial<NewProject>,
): Promise<Project | null> {
  const [row] = await db
    .update(projects)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(projects.id, id))
    .returning();
  return row ?? null;
}

export async function deleteProject(id: string): Promise<boolean> {
  const [row] = await db
    .delete(projects)
    .where(eq(projects.id, id))
    .returning({ id: projects.id });
  return !!row;
}

/**
 * Atomically allocate the next issue sequence number for a project.
 * Implemented as a single `UPDATE … RETURNING`, which Postgres serializes
 * per-row, so concurrent issue creation can never hand out the same number.
 *
 * Returns null if the project doesn't exist.
 */
export async function allocateNextIssueNumber(
  projectId: string,
): Promise<{ key: string; nextNumber: number } | null> {
  const [row] = await db
    .update(projects)
    .set({
      issueSequence: sql`${projects.issueSequence} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, projectId))
    .returning({ key: projects.key, nextNumber: projects.issueSequence });
  return row ?? null;
}
