import "server-only";

import type { AgentExecutionMode } from "@/lib/validations/agent-schema";
import type { AgentMode } from "@/lib/validations/session-schema";

// Agent definitions use `execute`, but session-level AgentMode uses
// `auto-edit` for the same idea. Map across the boundary.
export function executionModeToAgentMode(m: AgentExecutionMode): AgentMode {
  switch (m) {
    case "plan":
      return "plan";
    case "execute":
      return "auto-edit";
    case "ask":
      return "ask";
  }
}

export {
  buildAgentPrompt,
  buildIssueDocsSystemBlock,
  buildOpeningAgentPrompt,
} from "@/lib/sessions/agent-prompt";
