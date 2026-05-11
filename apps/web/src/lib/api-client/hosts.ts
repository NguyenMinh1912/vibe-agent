import type {
  CreateHostInput,
  CreatedHostKeyDTO,
  HostDTO,
  SetActiveHostInput,
  UpdateHostInput,
} from "@/lib/validations/host-schema";

import { apiFetch } from "./fetch";

export function listHostsRequest(): Promise<HostDTO[]> {
  return apiFetch<HostDTO[]>("/api/v1/hosts", { method: "GET" });
}

export function getHostRequest(id: string): Promise<HostDTO> {
  return apiFetch<HostDTO>(`/api/v1/hosts/${id}`, { method: "GET" });
}

export function createHostRequest(
  input: CreateHostInput,
): Promise<CreatedHostKeyDTO> {
  return apiFetch<CreatedHostKeyDTO>("/api/v1/hosts", {
    method: "POST",
    json: input,
  });
}

export function updateHostRequest(
  id: string,
  patch: UpdateHostInput,
): Promise<HostDTO> {
  return apiFetch<HostDTO>(`/api/v1/hosts/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteHostRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/hosts/${id}`, { method: "DELETE" });
}

export function rotateHostTokenRequest(
  id: string,
): Promise<CreatedHostKeyDTO> {
  return apiFetch<CreatedHostKeyDTO>(`/api/v1/hosts/${id}/rotate-token`, {
    method: "POST",
  });
}

export function setActiveHostRequest(input: SetActiveHostInput): Promise<void> {
  return apiFetch<void>("/api/v1/me/active-host", {
    method: "PATCH",
    json: input,
  });
}
