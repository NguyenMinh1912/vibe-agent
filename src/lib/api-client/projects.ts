import type { GlobalTerminalDTO } from "@/lib/validations/global-terminal-schema";
import type {
  CreateProjectInput,
  ListProjectsQuery,
  ProjectDTO,
  UpdateProjectInput,
} from "@/lib/validations/project-schema";

import { apiFetch } from "./fetch";

export function listProjectsRequest(
  query?: Partial<ListProjectsQuery>,
): Promise<ProjectDTO[]> {
  const params = new URLSearchParams();
  if (query?.page) params.set("page", String(query.page));
  if (query?.pageSize) params.set("pageSize", String(query.pageSize));
  const qs = params.toString();
  const path = qs ? `/api/v1/projects?${qs}` : `/api/v1/projects`;
  return apiFetch<ProjectDTO[]>(path, { method: "GET" });
}

export function createProjectRequest(
  input: CreateProjectInput,
): Promise<ProjectDTO> {
  return apiFetch<ProjectDTO>("/api/v1/projects", {
    method: "POST",
    json: input,
  });
}

export function getProjectRequest(id: string): Promise<ProjectDTO> {
  return apiFetch<ProjectDTO>(`/api/v1/projects/${id}`, { method: "GET" });
}

export function updateProjectRequest(
  id: string,
  patch: UpdateProjectInput,
): Promise<ProjectDTO> {
  return apiFetch<ProjectDTO>(`/api/v1/projects/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function getActiveProjectPreviewRequest(
  projectId: string,
): Promise<GlobalTerminalDTO | null> {
  return apiFetch<GlobalTerminalDTO | null>(
    `/api/v1/projects/${projectId}/preview`,
    { method: "GET" },
  );
}

export function startProjectPreviewRequest(
  projectId: string,
): Promise<GlobalTerminalDTO> {
  return apiFetch<GlobalTerminalDTO>(`/api/v1/projects/${projectId}/preview`, {
    method: "POST",
  });
}

export function stopProjectPreviewRequest(projectId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/projects/${projectId}/preview`, {
    method: "DELETE",
  });
}
