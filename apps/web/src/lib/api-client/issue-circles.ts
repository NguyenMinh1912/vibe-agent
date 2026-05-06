import type {
  CreateIssueCircleInput,
  IssueCircleDTO,
  UpdateIssueCircleInput,
} from "@/lib/validations/issue-circle-schema";
import type {
  IssueDTO,
  IssuePriority,
  IssueStatus,
} from "@/lib/validations/issue-schema";

import { apiFetch, apiFetchWithMeta } from "./fetch";

export function listIssueCirclesRequest(
  projectId: string,
  options: { limit?: number } = {},
): Promise<IssueCircleDTO[]> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set("limit", String(options.limit));
  const qs = params.toString();
  return apiFetch<IssueCircleDTO[]>(
    `/api/v1/projects/${projectId}/circles${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}

export function getIssueCircleRequest(
  projectId: string,
  circleId: string,
): Promise<IssueCircleDTO> {
  return apiFetch<IssueCircleDTO>(
    `/api/v1/projects/${projectId}/circles/${circleId}`,
    { method: "GET" },
  );
}

export function createIssueCircleRequest(
  projectId: string,
  input: CreateIssueCircleInput,
): Promise<IssueCircleDTO> {
  return apiFetch<IssueCircleDTO>(`/api/v1/projects/${projectId}/circles`, {
    method: "POST",
    json: input,
  });
}

export function updateIssueCircleRequest(
  projectId: string,
  circleId: string,
  patch: UpdateIssueCircleInput,
): Promise<IssueCircleDTO> {
  return apiFetch<IssueCircleDTO>(
    `/api/v1/projects/${projectId}/circles/${circleId}`,
    { method: "PATCH", json: patch },
  );
}

export function deleteIssueCircleRequest(
  projectId: string,
  circleId: string,
): Promise<void> {
  return apiFetch<void>(
    `/api/v1/projects/${projectId}/circles/${circleId}`,
    { method: "DELETE" },
  );
}

export type ListCircleIssuesRequestInput = {
  projectId: string;
  circleId: string;
  page?: number;
  pageSize?: number;
  status?: IssueStatus | IssueStatus[];
  priority?: IssuePriority;
  q?: string;
};

export type ListCircleIssuesPage = {
  items: IssueDTO[];
  total: number;
  page: number;
  pageSize: number;
};

export async function listCircleIssuesRequest(
  query: ListCircleIssuesRequestInput,
): Promise<ListCircleIssuesPage> {
  const params = new URLSearchParams();
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  if (query.status) {
    const statuses = Array.isArray(query.status)
      ? query.status
      : [query.status];
    for (const s of statuses) params.append("status", s);
  }
  if (query.priority) params.set("priority", query.priority);
  if (query.q && query.q.trim().length > 0) params.set("q", query.q);
  const qs = params.toString();
  const { data, meta } = await apiFetchWithMeta<IssueDTO[]>(
    `/api/v1/projects/${query.projectId}/circles/${query.circleId}/issues${
      qs ? `?${qs}` : ""
    }`,
    { method: "GET" },
  );
  return {
    items: data,
    total: typeof meta?.total === "number" ? meta.total : data.length,
    page: typeof meta?.page === "number" ? meta.page : query.page ?? 1,
    pageSize:
      typeof meta?.pageSize === "number"
        ? meta.pageSize
        : query.pageSize ?? data.length,
  };
}

export type AddIssuesToCircleResponse = { added: string[] };

export function addIssuesToCircleRequest(
  projectId: string,
  circleId: string,
  issueIds: string[],
): Promise<AddIssuesToCircleResponse> {
  return apiFetch<AddIssuesToCircleResponse>(
    `/api/v1/projects/${projectId}/circles/${circleId}/issues`,
    { method: "POST", json: { issueIds } },
  );
}

export function removeIssueFromCircleRequest(
  projectId: string,
  circleId: string,
  issueId: string,
): Promise<void> {
  return apiFetch<void>(
    `/api/v1/projects/${projectId}/circles/${circleId}/issues/${issueId}`,
    { method: "DELETE" },
  );
}
