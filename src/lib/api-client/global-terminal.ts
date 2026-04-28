import type { GlobalTerminalDTO } from "@/lib/validations/global-terminal-schema";

import { apiFetch } from "./fetch";

export function listGlobalTerminalsRequest(): Promise<GlobalTerminalDTO[]> {
  return apiFetch<GlobalTerminalDTO[]>(`/api/v1/global-terminal`, {
    method: "GET",
  });
}

export function createGlobalTerminalRequest(
  input: { title?: string } = {},
): Promise<GlobalTerminalDTO> {
  return apiFetch<GlobalTerminalDTO>(`/api/v1/global-terminal`, {
    method: "POST",
    json: input,
  });
}

export function renameGlobalTerminalRequest(
  id: string,
  title: string,
): Promise<GlobalTerminalDTO> {
  return apiFetch<GlobalTerminalDTO>(`/api/v1/global-terminal/${id}`, {
    method: "PATCH",
    json: { title },
  });
}

export function deleteGlobalTerminalRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/global-terminal/${id}`, {
    method: "DELETE",
  });
}

export function sendGlobalTerminalInputRequest(
  id: string,
  data: string,
): Promise<void> {
  return apiFetch<void>(`/api/v1/global-terminal/${id}/input`, {
    method: "POST",
    json: { data },
  });
}
