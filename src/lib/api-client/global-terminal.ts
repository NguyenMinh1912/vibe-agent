import type { GlobalTerminalDTO } from "@/lib/validations/global-terminal-schema";

import { apiFetch } from "./fetch";

export function createGlobalTerminalRequest(): Promise<GlobalTerminalDTO> {
  return apiFetch<GlobalTerminalDTO>(`/api/v1/global-terminal`, {
    method: "POST",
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
