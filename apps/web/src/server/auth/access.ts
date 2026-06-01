import "server-only";

import { and, eq, inArray, or, sql } from "drizzle-orm";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import {
  cicdRuns,
  cicdSshCredentials,
  cicdWorkflows,
} from "@/lib/db/schema/ci-cd";
import { comments } from "@/lib/db/schema/comments";
import { documents } from "@/lib/db/schema/documents";
import { issues } from "@/lib/db/schema/issues";
import { organizationMembers } from "@/lib/db/schema/organization-members";
import { projectMembers } from "@/lib/db/schema/project-members";
import { projects } from "@/lib/db/schema/projects";
import { sessions } from "@/lib/db/schema/sessions";
import type { UserRole } from "@/server/auth/session";

export type AccessLevel = "view" | "edit" | "admin";

// "all" is a sentinel meaning "no row filter" — used by repository list
// queries when the calling user is a system admin.
export type AccessibleProjectScope = string[] | "all";

type ProjectRoleRow = { role: "admin" | "editor" | "viewer" };
type OrgRoleRow = { role: "owner" | "admin" | "member" };

const PROJECT_ROLE_RANK: Record<ProjectRoleRow["role"], number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
};
const ORG_ROLE_RANK: Record<OrgRoleRow["role"], number> = {
  member: 1,
  admin: 2,
  owner: 3,
};
const LEVEL_RANK: Record<AccessLevel, number> = {
  view: 1,
  edit: 2,
  admin: 3,
};

/**
 * Set of project ids the user can see at the `view` level (or higher).
 * System admins get the `"all"` sentinel so callers can skip the WHERE clause.
 */
export async function getAccessibleProjectIds(
  userId: string,
  userRole: UserRole,
): Promise<AccessibleProjectScope> {
  if (userRole === "admin") return "all";

  // Projects via direct membership.
  const direct = await db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(eq(projectMembers.userId, userId));

  // Projects whose org grants the user owner/admin (inherited project access).
  const inherited = await db
    .select({ projectId: projects.id })
    .from(projects)
    .innerJoin(
      organizationMembers,
      eq(organizationMembers.organizationId, projects.organizationId),
    )
    .where(
      and(
        eq(organizationMembers.userId, userId),
        inArray(organizationMembers.role, ["owner", "admin"]),
      ),
    );

  const ids = new Set<string>();
  for (const row of direct) ids.add(row.projectId);
  for (const row of inherited) ids.add(row.projectId);
  return [...ids];
}

/**
 * Resolve the *effective* access level a user has on a single project,
 * taking system-admin bypass, project membership, and org owner/admin
 * inheritance into account. Returns null if the user has no access.
 */
async function effectiveLevel(
  userId: string,
  userRole: UserRole,
  projectId: string,
): Promise<AccessLevel | null> {
  if (userRole === "admin") return "admin";

  const [project] = await db
    .select({ organizationId: projects.organizationId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return null;

  const [pm] = await db
    .select({ role: projectMembers.role })
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.userId, userId),
      ),
    )
    .limit(1);

  // Pre-seed legacy rows may have null organization_id; in that case there
  // is no org membership to inherit from.
  const om = project.organizationId
    ? (
        await db
          .select({ role: organizationMembers.role })
          .from(organizationMembers)
          .where(
            and(
              eq(
                organizationMembers.organizationId,
                project.organizationId,
              ),
              eq(organizationMembers.userId, userId),
            ),
          )
          .limit(1)
      )[0]
    : undefined;

  // Highest rank wins. Org owner/admin grants project-admin; org member alone
  // grants nothing on a project they have not been explicitly added to.
  const ranks: number[] = [];
  if (pm) ranks.push(PROJECT_ROLE_RANK[pm.role]);
  if (om && (om.role === "owner" || om.role === "admin"))
    ranks.push(PROJECT_ROLE_RANK.admin);

  if (ranks.length === 0) return null;
  const best = Math.max(...ranks);
  return (Object.keys(PROJECT_ROLE_RANK) as ProjectRoleRow["role"][]).find(
    (r) => PROJECT_ROLE_RANK[r] === best,
  ) as AccessLevel;
}

export async function assertCanAccessProject(
  userId: string,
  userRole: UserRole,
  projectId: string,
  level: AccessLevel = "view",
): Promise<void> {
  const effective = await effectiveLevel(userId, userRole, projectId);
  if (!effective) throw ApiError.notFound("Project not found");
  if (LEVEL_RANK[effective] < LEVEL_RANK[level]) throw ApiError.forbidden();
}

export async function assertCanAccessIssue(
  userId: string,
  userRole: UserRole,
  issueId: string,
  level: AccessLevel = "view",
): Promise<void> {
  const [row] = await db
    .select({ projectId: issues.projectId })
    .from(issues)
    .where(eq(issues.id, issueId))
    .limit(1);
  if (!row) throw ApiError.notFound("Issue not found");
  await assertCanAccessProject(userId, userRole, row.projectId, level);
}

export async function assertCanAccessComment(
  userId: string,
  userRole: UserRole,
  commentId: string,
  level: AccessLevel = "view",
): Promise<void> {
  const [row] = await db
    .select({ issueId: comments.issueId })
    .from(comments)
    .where(eq(comments.id, commentId))
    .limit(1);
  if (!row) throw ApiError.notFound("Comment not found");
  await assertCanAccessIssue(userId, userRole, row.issueId, level);
}

/**
 * Documents form a polymorphic tree: each one points at a project, an
 * issue, or another document (sub-pages). Walk the parent chain via
 * recursive CTE until we hit a project- or issue-rooted doc, then
 * delegate to the matching assertion. Throws 404 if the chain is broken.
 */
export async function assertCanAccessDocument(
  userId: string,
  userRole: UserRole,
  documentId: string,
  level: AccessLevel = "view",
): Promise<void> {
  const rows = await db.execute<{ link_entity: string; link_id: string }>(sql`
    WITH RECURSIVE chain AS (
      SELECT id, parent_id, link_entity, link_id, 1 AS depth
      FROM ${documents}
      WHERE id = ${documentId}
      UNION ALL
      SELECT d.id, d.parent_id, d.link_entity, d.link_id, c.depth + 1
      FROM ${documents} d
      JOIN chain c ON c.parent_id = d.id
      WHERE c.depth < 50
    )
    SELECT link_entity, link_id FROM chain
    WHERE link_entity <> 'document'
    ORDER BY depth DESC
    LIMIT 1
  `);
  const row = rows[0];
  if (!row) throw ApiError.notFound("Document not found");
  if (row.link_entity === "project") {
    await assertCanAccessProject(userId, userRole, row.link_id, level);
  } else if (
    row.link_entity === "issue" ||
    // Agent context docs are issue-scoped (link_id = issue id); access is
    // governed by the same rules as the issue they hang off.
    row.link_entity === "agent_issue_docs"
  ) {
    await assertCanAccessIssue(userId, userRole, row.link_id, level);
  } else {
    // Should be unreachable — the CTE excludes link_entity = 'document'.
    throw ApiError.notFound("Document root not found");
  }
}

export async function assertCanAccessSession(
  userId: string,
  userRole: UserRole,
  sessionId: string,
  level: AccessLevel = "view",
): Promise<void> {
  const [row] = await db
    .select({ projectId: issues.projectId })
    .from(sessions)
    .innerJoin(issues, eq(sessions.issueId, issues.id))
    .where(eq(sessions.id, sessionId))
    .limit(1);
  if (!row) throw ApiError.notFound("Session not found");
  await assertCanAccessProject(userId, userRole, row.projectId, level);
}

export async function assertCanAccessCicdWorkflow(
  userId: string,
  userRole: UserRole,
  workflowId: string,
  level: AccessLevel = "view",
): Promise<void> {
  const [row] = await db
    .select({ projectId: cicdWorkflows.projectId })
    .from(cicdWorkflows)
    .where(eq(cicdWorkflows.id, workflowId))
    .limit(1);
  if (!row) throw ApiError.notFound("Workflow not found");
  await assertCanAccessProject(userId, userRole, row.projectId, level);
}

export async function assertCanAccessCicdRun(
  userId: string,
  userRole: UserRole,
  runId: string,
  level: AccessLevel = "view",
): Promise<void> {
  const [row] = await db
    .select({ projectId: cicdWorkflows.projectId })
    .from(cicdRuns)
    .innerJoin(cicdWorkflows, eq(cicdRuns.workflowId, cicdWorkflows.id))
    .where(eq(cicdRuns.id, runId))
    .limit(1);
  if (!row) throw ApiError.notFound("Run not found");
  await assertCanAccessProject(userId, userRole, row.projectId, level);
}

export async function assertCanAccessSshCredential(
  userId: string,
  userRole: UserRole,
  credentialId: string,
  level: AccessLevel = "view",
): Promise<void> {
  const [row] = await db
    .select({ projectId: cicdSshCredentials.projectId })
    .from(cicdSshCredentials)
    .where(eq(cicdSshCredentials.id, credentialId))
    .limit(1);
  if (!row) throw ApiError.notFound("SSH credential not found");
  await assertCanAccessProject(userId, userRole, row.projectId, level);
}

/**
 * Resolve the org the user will write into when creating a new project.
 * For now: any org where the user is owner or admin, falling back to the
 * first org they belong to (oldest membership). UI-level org switching
 * lands in Phase 6.
 *
 * Throws if the user belongs to no organization — after the VIBE-164
 * migration this cannot happen for existing users.
 */
export async function resolveDefaultOrganizationId(
  userId: string,
): Promise<string> {
  const rows = await db
    .select({
      organizationId: organizationMembers.organizationId,
      role: organizationMembers.role,
      createdAt: organizationMembers.createdAt,
    })
    .from(organizationMembers)
    .where(eq(organizationMembers.userId, userId));

  if (rows.length === 0) {
    throw ApiError.forbidden("User does not belong to any organization");
  }

  rows.sort((a, b) => {
    const rankDiff = ORG_ROLE_RANK[b.role] - ORG_ROLE_RANK[a.role];
    if (rankDiff !== 0) return rankDiff;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
  return rows[0]!.organizationId;
}

/**
 * Drizzle WHERE fragment that constrains `projects` rows to the user's
 * accessible scope. Returns `undefined` when scope is `"all"` so callers
 * can spread it conditionally into `.where(...)`.
 */
export function projectsScopeFilter(scope: AccessibleProjectScope) {
  if (scope === "all") return undefined;
  if (scope.length === 0) return eq(projects.id, "00000000-0000-0000-0000-000000000000");
  return inArray(projects.id, scope);
}

export function _internalsForTests() {
  return { PROJECT_ROLE_RANK, ORG_ROLE_RANK, LEVEL_RANK, or };
}
