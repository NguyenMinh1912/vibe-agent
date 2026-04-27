import type {
  CreateSessionInput,
  SendAgentMessageInput,
  SessionDTO,
  SessionWithIssueDTO,
} from "@/lib/validations/session-schema";

import { apiFetch } from "./fetch";

export function listSessionsRequest(issueId: string): Promise<SessionDTO[]> {
  const params = new URLSearchParams({ issueId });
  return apiFetch<SessionDTO[]>(`/api/v1/sessions?${params.toString()}`, {
    method: "GET",
  });
}

export function listAllSessionsRequest(): Promise<SessionWithIssueDTO[]> {
  return apiFetch<SessionWithIssueDTO[]>(`/api/v1/sessions`, { method: "GET" });
}

export function getSessionRequest(id: string): Promise<SessionDTO> {
  return apiFetch<SessionDTO>(`/api/v1/sessions/${id}`, { method: "GET" });
}

export function startSessionRequest(
  input: CreateSessionInput,
): Promise<SessionDTO> {
  return apiFetch<SessionDTO>(`/api/v1/sessions`, {
    method: "POST",
    json: input,
  });
}

export function stopSessionRequest(id: string): Promise<SessionDTO> {
  return apiFetch<SessionDTO>(`/api/v1/sessions/${id}/stop`, {
    method: "POST",
  });
}

export function deleteSessionRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/sessions/${id}`, { method: "DELETE" });
}

export function sendSessionInputRequest(
  id: string,
  data: string,
): Promise<void> {
  return apiFetch<void>(`/api/v1/sessions/${id}/input`, {
    method: "POST",
    json: { data },
  });
}

export function sendAgentMessageRequest(
  id: string,
  input: SendAgentMessageInput,
): Promise<void> {
  return apiFetch<void>(`/api/v1/sessions/${id}/agent/messages`, {
    method: "POST",
    json: input,
  });
}

export function cancelAgentRunRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/sessions/${id}/agent/cancel`, {
    method: "POST",
  });
}

export function resumeAgentInTerminalRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/sessions/${id}/agent/resume-terminal`, {
    method: "POST",
  });
}
