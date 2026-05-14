import "server-only";

import { and, count, desc, eq, exists, inArray, or, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { organizationMembers } from "@/lib/db/schema/organization-members";
import { projectMembers } from "@/lib/db/schema/project-members";
import {
  projects,
  type NewProject,
  type Project,
} from "@/lib/db/schema/projects";
import type { AccessibleProjectScope } from "@/server/auth/access";
import type { UserRole } from "@/server/auth/session";

export type ProjectActor = { userId: string; userRole: UserRole };

// Drizzle WHERE fragment that restricts `projects` rows to those the actor
// can see (direct project membership, or org owner/admin inheritance).
// System admins skip the filter and see everything — callers should pass
// the role and short-circuit before calling this.
function actorAccessibleProjectFilter(actor: ProjectActor) {
  return or(
    exists(
      db
        .select({ x: sql`1` })
        .from(projectMembers)
        .where(
          and(
            eq(projectMembers.projectId, projects.id),
            eq(projectMembers.userId, actor.userId),
          ),
        ),
    ),
    exists(
      db
        .select({ x: sql`1` })
        .from(organizationMembers)
        .where(
          and(
            eq(organizationMembers.organizationId, projects.organizationId),
            eq(organizationMembers.userId, actor.userId),
            inArray(organizationMembers.role, ["owner", "admin"]),
          ),
        ),
    ),
  );
}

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

// Actor-scoped fetchers — the access predicate lives inside the WHERE
// clause so a missing route-level assertion can't leak data. System
// admins bypass the join and see everything.
export async function findAccessibleProjectById(
  id: string,
  actor: ProjectActor,
): Promise<Project | null> {
  if (actor.userRole === "admin") return findProjectById(id);
  const [row] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), actorAccessibleProjectFilter(actor)))
    .limit(1);
  return row ?? null;
}

export async function findAccessibleProjectByKey(
  key: string,
  actor: ProjectActor,
): Promise<Project | null> {
  if (actor.userRole === "admin") return findProjectByKey(key);
  const [row] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.key, key), actorAccessibleProjectFilter(actor)))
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
