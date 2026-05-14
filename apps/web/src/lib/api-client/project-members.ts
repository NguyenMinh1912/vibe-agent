import type {
  AddProjectMemberInput,
  ProjectMemberDTO,
  ProjectMemberRole,
} from "@/lib/validations/project-member-schema";

import { apiFetch } from "./fetch";

export function listProjectMembersRequest(
  projectId: string,
): Promise<ProjectMemberDTO[]> {
  return apiFetch<ProjectMemberDTO[]>(
    `/api/v1/projects/${projectId}/members`,
    { method: "GET" },
  );
}

export function addProjectMemberRequest(
  projectId: string,
  input: AddProjectMemberInput,
): Promise<ProjectMemberDTO> {
  return apiFetch<ProjectMemberDTO>(
    `/api/v1/projects/${projectId}/members`,
    { method: "POST", json: input },
  );
}

export function updateProjectMemberRoleRequest(
  projectId: string,
  userId: string,
  role: ProjectMemberRole,
): Promise<{ userId: string; role: ProjectMemberRole }> {
  return apiFetch(
    `/api/v1/projects/${projectId}/members/${userId}`,
    { method: "PATCH", json: { role } },
  );
}

export function removeProjectMemberRequest(
  projectId: string,
  userId: string,
): Promise<void> {
  return apiFetch<void>(
    `/api/v1/projects/${projectId}/members/${userId}`,
    { method: "DELETE" },
  );
}
