import "server-only";

import { ApiError } from "@/lib/api";
import type {
  AddProjectMemberInput,
  ProjectMemberDTO,
  ProjectMemberRole,
} from "@/lib/validations/project-member-schema";
import { findUserByEmail } from "@/server/auth/user.repository";

import {
  deleteProjectMember as deleteProjectMemberRow,
  findProjectMember,
  insertProjectMember,
  listProjectMembersWithUser,
  updateProjectMemberRole,
  type ProjectMemberWithUser,
} from "./project-member.repository";

function toDTO(row: ProjectMemberWithUser): ProjectMemberDTO {
  return {
    userId: row.userId,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listProjectMembers(
  projectId: string,
): Promise<ProjectMemberDTO[]> {
  const rows = await listProjectMembersWithUser(projectId);
  return rows.map(toDTO);
}

export async function addProjectMember(
  projectId: string,
  input: AddProjectMemberInput,
): Promise<ProjectMemberDTO> {
  const user = await findUserByEmail(input.email);
  if (!user) {
    throw ApiError.notFound(
      `No registered user with email "${input.email}"`,
    );
  }
  const existing = await findProjectMember(projectId, user.id);
  if (existing) {
    throw ApiError.conflict("User is already a member of this project");
  }
  await insertProjectMember({
    projectId,
    userId: user.id,
    role: input.role,
  });
  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    role: input.role,
    createdAt: new Date().toISOString(),
  };
}

export async function changeProjectMemberRole(
  projectId: string,
  userId: string,
  role: ProjectMemberRole,
): Promise<void> {
  const updated = await updateProjectMemberRole(projectId, userId, role);
  if (!updated) throw ApiError.notFound("Project member not found");
}

export async function removeProjectMember(
  projectId: string,
  userId: string,
): Promise<void> {
  // Refuse to remove the last admin so a project always has at least one
  // owner who can manage membership.
  const members = await listProjectMembersWithUser(projectId);
  const admins = members.filter((m) => m.role === "admin");
  const target = members.find((m) => m.userId === userId);
  if (!target) throw ApiError.notFound("Project member not found");
  if (target.role === "admin" && admins.length === 1) {
    throw ApiError.badRequest(
      "Cannot remove the last admin from this project",
    );
  }
  const removed = await deleteProjectMemberRow(projectId, userId);
  if (!removed) throw ApiError.notFound("Project member not found");
}
