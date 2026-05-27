import "server-only";

import type { Session } from "@/lib/db/schema/sessions";
import type {
  AgentMode,
  AgentModel,
  AgentRunStatus,
  SessionDTO,
  SessionKind,
} from "@/lib/validations/session-schema";

export function toSessionDTO(row: Session): SessionDTO {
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
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
