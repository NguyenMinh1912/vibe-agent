import type { SpecError } from "@/lib/ci-cd/spec-parse";
import type {
  CicdRunDetailDTO,
  CicdRunSummaryDTO,
  CicdWorkflowDTO,
  CicdWorkflowSummaryDTO,
  CreateWorkflowInput,
  UpdateWorkflowInput,
} from "@/lib/validations/ci-cd-schema";

import { apiFetch } from "./fetch";

export function listProjectWorkflowsRequest(
  projectId: string,
): Promise<CicdWorkflowSummaryDTO[]> {
  return apiFetch<CicdWorkflowSummaryDTO[]>(
    `/api/v1/projects/${projectId}/ci-cd/workflows`,
    { method: "GET" },
  );
}

export function createWorkflowRequest(
  projectId: string,
  input: CreateWorkflowInput,
): Promise<CicdWorkflowDTO> {
  return apiFetch<CicdWorkflowDTO>(
    `/api/v1/projects/${projectId}/ci-cd/workflows`,
    { method: "POST", json: input },
  );
}

export function getWorkflowRequest(id: string): Promise<CicdWorkflowDTO> {
  return apiFetch<CicdWorkflowDTO>(`/api/v1/ci-cd/workflows/${id}`, {
    method: "GET",
  });
}

export function updateWorkflowRequest(
  id: string,
  input: UpdateWorkflowInput,
): Promise<CicdWorkflowDTO> {
  return apiFetch<CicdWorkflowDTO>(`/api/v1/ci-cd/workflows/${id}`, {
    method: "PATCH",
    json: input,
  });
}

export function deleteWorkflowRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/ci-cd/workflows/${id}`, {
    method: "DELETE",
  });
}

export type ValidateResult =
  | { ok: true; name: string; branch: string; stepCount: number }
  | { ok: false; errors: SpecError[] };

export function validateWorkflowRequest(
  projectId: string,
  spec: string,
): Promise<ValidateResult> {
  return apiFetch<ValidateResult>(`/api/v1/ci-cd/workflows/validate`, {
    method: "POST",
    json: { projectId, spec },
  });
}

export function listRunsRequest(
  workflowId: string,
): Promise<CicdRunSummaryDTO[]> {
  return apiFetch<CicdRunSummaryDTO[]>(
    `/api/v1/ci-cd/workflows/${workflowId}/runs`,
    { method: "GET" },
  );
}

export function triggerRunRequest(
  workflowId: string,
): Promise<CicdRunSummaryDTO> {
  return apiFetch<CicdRunSummaryDTO>(
    `/api/v1/ci-cd/workflows/${workflowId}/runs`,
    { method: "POST" },
  );
}

export function getRunRequest(id: string): Promise<CicdRunDetailDTO> {
  return apiFetch<CicdRunDetailDTO>(`/api/v1/ci-cd/runs/${id}`, {
    method: "GET",
  });
}
