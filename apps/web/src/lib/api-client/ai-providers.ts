import type {
  AiProviderDTO,
  CreateAiProviderInput,
  ListAiProvidersQuery,
  UpdateAiProviderInput,
} from "@/lib/validations/ai-provider-schema";

import { apiFetch } from "./fetch";

export function listAiProvidersRequest(
  query: Partial<ListAiProvidersQuery> = {},
): Promise<AiProviderDTO[]> {
  const params = new URLSearchParams();
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const qs = params.toString();
  return apiFetch<AiProviderDTO[]>(
    `/api/v1/ai-providers${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}

export function getAiProviderRequest(id: string): Promise<AiProviderDTO> {
  return apiFetch<AiProviderDTO>(`/api/v1/ai-providers/${id}`, {
    method: "GET",
  });
}

export function createAiProviderRequest(
  input: CreateAiProviderInput,
): Promise<AiProviderDTO> {
  return apiFetch<AiProviderDTO>("/api/v1/ai-providers", {
    method: "POST",
    json: input,
  });
}

export function updateAiProviderRequest(
  id: string,
  patch: UpdateAiProviderInput,
): Promise<AiProviderDTO> {
  return apiFetch<AiProviderDTO>(`/api/v1/ai-providers/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteAiProviderRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/ai-providers/${id}`, { method: "DELETE" });
}
