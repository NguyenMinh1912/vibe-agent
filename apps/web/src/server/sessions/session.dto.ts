import "server-only";

import type { Session } from "@/lib/db/schema/sessions";
import type {
  AgentMode,
  AgentModel,
  AgentRunStatus,
  SessionDTO,
  SessionKind,
} from "@/lib/validations/session-schema";

// `agent` carries the backing agent's display fields when the caller has
// joined the agents table (e.g. the issue's session list that feeds the live
// terminal card). Omitted everywhere the agent isn't needed — the fields
// default to null.
export function toSessionDTO(
  row: Session,
  agent?: { name: string | null; icon: string | null } | null,
): SessionDTO {
  return {
    id: row.id,
    issueId: row.issueId,
    kind: row.kind as SessionKind,
    worktreePath: row.worktreePath,
    branchName: row.branchName,
    processName: row.processName,
    status: row.status,
    agentClaudeSessionId: row.agentClaudeSessionId,
    agentModel: (row.agentModel as AgentModel | null) ?? null,
    agentMode: (row.agentMode as AgentMode | null) ?? null,
    agentRuntime: row.agentRuntime,
    agentRunStatus: row.agentRunStatus as AgentRunStatus,
    currentTask: row.currentTask,
    agentId: row.agentId,
    agentName: agent?.name ?? null,
    agentIcon: agent?.icon ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
