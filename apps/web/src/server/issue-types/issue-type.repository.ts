import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  issueTypes,
  type IssueType,
  type NewIssueType,
} from "@/lib/db/schema/issue-types";

export async function listIssueTypesByProject(
  projectId: string,
): Promise<IssueType[]> {
  return db
    .select()
    .from(issueTypes)
    .where(eq(issueTypes.projectId, projectId))
    .orderBy(issueTypes.createdAt);
}

export async function findIssueTypeById(
  id: string,
): Promise<IssueType | null> {
  const [row] = await db
    .select()
    .from(issueTypes)
    .where(eq(issueTypes.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertIssueType(data: NewIssueType): Promise<IssueType> {
  const [row] = await db.insert(issueTypes).values(data).returning();
  if (!row) throw new Error("Failed to insert issue type");
  return row;
}

export async function insertIssueTypes(
  data: NewIssueType[],
): Promise<IssueType[]> {
  if (data.length === 0) return [];
  return db.insert(issueTypes).values(data).returning();
}

export async function updateIssueType(
  id: string,
  patch: Partial<NewIssueType>,
): Promise<IssueType | null> {
  const [row] = await db
    .update(issueTypes)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(issueTypes.id, id))
    .returning();
  return row ?? null;
}

export async function deleteIssueType(id: string): Promise<boolean> {
  const rows = await db
    .delete(issueTypes)
    .where(eq(issueTypes.id, id))
    .returning({ id: issueTypes.id });
  return rows.length > 0;
}
