import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  projectMembers,
  type NewProjectMember,
  type ProjectMember,
} from "@/lib/db/schema/project-members";
import { users } from "@/lib/db/schema/users";
import type { ProjectMemberRole } from "@/lib/validations/project-member-schema";

export type ProjectMemberWithUser = ProjectMember & {
  email: string;
  name: string;
};

export async function listProjectMembersWithUser(
  projectId: string,
): Promise<ProjectMemberWithUser[]> {
  const rows = await db
    .select({
      id: projectMembers.id,
      projectId: projectMembers.projectId,
      userId: projectMembers.userId,
      role: projectMembers.role,
      createdAt: projectMembers.createdAt,
      email: users.email,
      name: users.name,
    })
    .from(projectMembers)
    .innerJoin(users, eq(projectMembers.userId, users.id))
    .where(eq(projectMembers.projectId, projectId))
    .orderBy(asc(users.email));
  return rows;
}

export async function findProjectMember(
  projectId: string,
  userId: string,
): Promise<ProjectMember | null> {
  const [row] = await db
    .select()
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.userId, userId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertProjectMember(
  data: NewProjectMember,
): Promise<ProjectMember> {
  const [row] = await db.insert(projectMembers).values(data).returning();
  if (!row) throw new Error("Failed to insert project member");
  return row;
}

export async function updateProjectMemberRole(
  projectId: string,
  userId: string,
  role: ProjectMemberRole,
): Promise<ProjectMember | null> {
  const [row] = await db
    .update(projectMembers)
    .set({ role })
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.userId, userId),
      ),
    )
    .returning();
  return row ?? null;
}

export async function deleteProjectMember(
  projectId: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .delete(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.userId, userId),
      ),
    )
    .returning({ id: projectMembers.id });
  return rows.length > 0;
}
