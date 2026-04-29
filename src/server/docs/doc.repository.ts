import "server-only";

import { desc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  projectDocs,
  type NewProjectDoc,
  type ProjectDoc,
} from "@/lib/db/schema/project-docs";

export async function listDocsByProject(
  projectId: string,
): Promise<ProjectDoc[]> {
  return db
    .select()
    .from(projectDocs)
    .where(eq(projectDocs.projectId, projectId))
    .orderBy(desc(projectDocs.updatedAt));
}

export async function findDocById(id: string): Promise<ProjectDoc | null> {
  const [row] = await db
    .select()
    .from(projectDocs)
    .where(eq(projectDocs.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertDoc(data: NewProjectDoc): Promise<ProjectDoc> {
  const [row] = await db.insert(projectDocs).values(data).returning();
  if (!row) throw new Error("Failed to insert doc");
  return row;
}

export async function updateDocRow(
  id: string,
  patch: Partial<NewProjectDoc>,
): Promise<ProjectDoc | null> {
  const [row] = await db
    .update(projectDocs)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(projectDocs.id, id))
    .returning();
  return row ?? null;
}

export async function deleteDocRow(id: string): Promise<boolean> {
  const rows = await db
    .delete(projectDocs)
    .where(eq(projectDocs.id, id))
    .returning({ id: projectDocs.id });
  return rows.length > 0;
}
