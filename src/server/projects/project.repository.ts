import "server-only";

import { count, desc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  projects,
  type NewProject,
  type Project,
} from "@/lib/db/schema/projects";

export async function listProjectsPage({
  page,
  pageSize,
}: {
  page: number;
  pageSize: number;
}): Promise<{ items: Project[]; total: number }> {
  const offset = (page - 1) * pageSize;
  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(projects)
      .orderBy(desc(projects.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ value: count() }).from(projects),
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
