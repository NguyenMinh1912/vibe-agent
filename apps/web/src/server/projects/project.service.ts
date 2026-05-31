import "server-only";

import { ApiError } from "@/lib/api";
import { encryptSecret } from "@/lib/crypto/secret-box";
import { db } from "@/lib/db";
import { projectMembers } from "@/lib/db/schema/project-members";
import { projects, type NewProject, type Project } from "@/lib/db/schema/projects";
import type {
  CreateProjectInput,
  ListProjectsQuery,
  ProjectDTO,
  UpdateProjectInput,
} from "@/lib/validations/project-schema";
import {
  resolveDefaultOrganizationId,
  type AccessibleProjectScope,
} from "@/server/auth/access";
import { insertIssueTypes } from "@/server/issue-types/issue-type.repository";

import { generateUniqueProjectKey } from "./key";
import {
  deleteProject as deleteProjectRow,
  findAccessibleProjectById,
  findAccessibleProjectByKey,
  findProjectByKey,
  listProjectsPage,
  updateProject as updateProjectRow,
  type ProjectActor,
} from "./project.repository";

function toProjectDTO(row: Project): ProjectDTO {
  return {
    id: row.id,
    name: row.name,
    key: row.key,
    repoPath: row.repoPath,
    worktreeBaseBranch: row.worktreeBaseBranch ?? null,
    previewScript: row.previewScript ?? null,
    vscodeSshHost: row.vscodeSshHost ?? null,
    hasBitbucketToken: Boolean(row.bitbucketTokenCipher),
    bitbucketUsername: row.bitbucketUsername ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listProjects(
  q: ListProjectsQuery,
  scope: AccessibleProjectScope,
): Promise<{
  items: ProjectDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const { items, total } = await listProjectsPage({ ...q, scope });
  return {
    items: items.map(toProjectDTO),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function createProject(
  input: CreateProjectInput,
  actor: { userId: string },
): Promise<ProjectDTO> {
  let key: string;
  if (input.key) {
    // Caller supplied a key — must be free.
    const existing = await findProjectByKey(input.key);
    if (existing) {
      throw ApiError.conflict(`Project key "${input.key}" is already in use`);
    }
    key = input.key;
  } else {
    key = await generateUniqueProjectKey(input.name);
  }

  const organizationId = await resolveDefaultOrganizationId(actor.userId);

  // Project row + creator's project_members entry are committed together
  // so a new project always has at least one owner.
  const row = await db.transaction(async (tx) => {
    const [project] = await tx
      .insert(projects)
      .values({
        name: input.name,
        key,
        repoPath: input.repoPath,
        worktreeBaseBranch: input.worktreeBaseBranch ?? null,
        previewScript: input.previewScript ?? null,
        vscodeSshHost: input.vscodeSshHost ?? null,
        organizationId,
      })
      .returning();
    if (!project) throw new Error("Failed to insert project");

    await tx.insert(projectMembers).values({
      projectId: project.id,
      userId: actor.userId,
      role: "admin",
    });

    return project;
  });

  const issueTypesSeed = input.issueTypes ?? [];
  if (issueTypesSeed.length > 0) {
    await insertIssueTypes(
      issueTypesSeed.map((t) => ({
        projectId: row.id,
        name: t.name,
        color: t.color ?? "#6B7280",
      })),
    );
  }

  return toProjectDTO(row);
}

// The actor is required so the membership filter is applied at the query
// layer: a caller that forgets to assert access cannot read another
// user's project, the SQL simply returns no row.
export async function getProjectById(
  id: string,
  actor: ProjectActor,
): Promise<ProjectDTO> {
  const row = await findAccessibleProjectById(id, actor);
  if (!row) throw ApiError.notFound("Project not found");
  return toProjectDTO(row);
}

export async function getProjectByKey(
  key: string,
  actor: ProjectActor,
): Promise<ProjectDTO> {
  const row = await findAccessibleProjectByKey(key, actor);
  if (!row) throw ApiError.notFound("Project not found");
  return toProjectDTO(row);
}

export async function updateProject(
  id: string,
  patch: UpdateProjectInput,
): Promise<ProjectDTO> {
  // The Bitbucket token is a write-only secret: it maps to the encrypted
  // cipher/nonce column pair rather than a plain column, so translate it
  // here before handing the patch to the repository. `null` clears it.
  const { bitbucketToken, ...rest } = patch;
  const dbPatch: Partial<NewProject> = { ...rest };
  if (bitbucketToken !== undefined) {
    if (bitbucketToken === null) {
      dbPatch.bitbucketTokenCipher = null;
      dbPatch.bitbucketTokenNonce = null;
    } else {
      const enc = encryptSecret(bitbucketToken);
      dbPatch.bitbucketTokenCipher = enc.cipher;
      dbPatch.bitbucketTokenNonce = enc.nonce;
    }
  }

  const row = await updateProjectRow(id, dbPatch);
  if (!row) throw ApiError.notFound("Project not found");
  return toProjectDTO(row);
}

export async function deleteProject(id: string): Promise<void> {
  const deleted = await deleteProjectRow(id);
  if (!deleted) throw ApiError.notFound("Project not found");
}
