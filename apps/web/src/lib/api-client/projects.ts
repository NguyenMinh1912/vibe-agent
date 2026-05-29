import type { ListBranchesResponse } from "@vibe/host-protocol";

import type { GlobalTerminalDTO } from "@/lib/validations/global-terminal-schema";
import type {
  CreateProjectInput,
  ListProjectsQuery,
  ProjectDTO,
  UpdateProjectInput,
} from "@/lib/validations/project-schema";
import type {
  ListProjectPullRequestsQuery,
  MergePullRequestInput,
  PullRequestDTO,
} from "@/lib/validations/pull-request-schema";

import { apiFetch, apiFetchWithMeta } from "./fetch";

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

export function listProjectBranchesRequest(
  id: string,
): Promise<ListBranchesResponse> {
  return apiFetch<ListBranchesResponse>(`/api/v1/projects/${id}/branches`, {
    method: "GET",
  });
}

export function deleteProjectRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/projects/${id}`, { method: "DELETE" });
}

export function disconnectProjectGithubRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/projects/${id}/github/disconnect`, {
    method: "POST",
  });
}

export function mergePullRequestRequest(
  projectId: string,
  prNumber: number,
  input: MergePullRequestInput,
): Promise<void> {
  return apiFetch<void>(
    `/api/v1/projects/${projectId}/pull-requests/${prNumber}/merge`,
    { method: "POST", json: input },
  );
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

export async function listProjectPullRequestsRequest(
  id: string,
  query?: Partial<ListProjectPullRequestsQuery>,
): Promise<{ items: PullRequestDTO[]; total: number }> {
  const params = new URLSearchParams();
  if (query?.page) params.set("page", String(query.page));
  if (query?.pageSize) params.set("pageSize", String(query.pageSize));
  if (query?.state) params.set("state", query.state);
  const qs = params.toString();
  const path = qs
    ? `/api/v1/projects/${id}/pull-requests?${qs}`
    : `/api/v1/projects/${id}/pull-requests`;
  const { data, meta } = await apiFetchWithMeta<PullRequestDTO[]>(path, {
    method: "GET",
  });
  return { items: data, total: meta?.total ?? data.length };
}
