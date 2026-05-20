import type { AgentContextUsageResponse } from "@vibe/host-protocol";

import type {
  AgentEventsPageDTO,
  CreateSessionInput,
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

// Terminal stdin, agent prompts, and run cancellation now ride the
// multiplexed WebSocket — see lib/ws/client.ts and src/server/ws/actions.ts.

export function resumeAgentInTerminalRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/sessions/${id}/agent/resume-terminal`, {
    method: "POST",
  });
}

// Live SDK `/context` breakdown for a session. Returns
// `{ status: "stopped" }` when the agent run isn't active — callers
// should hide their breakdown UI in that case.
export function getAgentContextUsageRequest(
  id: string,
): Promise<AgentContextUsageResponse> {
  return apiFetch<AgentContextUsageResponse>(
    `/api/v1/sessions/${id}/agent/context`,
    { method: "GET" },
  );
}

// Fetch a page of an agent session's persisted events. Omit `beforeSeq`
// for the latest page; pass the current oldest seq to walk backwards.
export function listAgentEventsRequest(
  id: string,
  opts: { limit?: number; beforeSeq?: number } = {},
): Promise<AgentEventsPageDTO> {
  const params = new URLSearchParams();
  if (opts.limit !== undefined) params.set("limit", String(opts.limit));
  if (opts.beforeSeq !== undefined) {
    params.set("beforeSeq", String(opts.beforeSeq));
  }
  const qs = params.toString();
  return apiFetch<AgentEventsPageDTO>(
    `/api/v1/sessions/${id}/agent/events${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}
