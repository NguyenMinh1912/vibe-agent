import { AGENT_TEMPLATES } from "./templates";
import type { AgentTemplate } from "./types";

export type { AgentTemplate, AgentTemplateCategory } from "./types";
export { AGENT_TEMPLATES } from "./templates";

// Single accessor so a future swap to a remote/JSON/MD registry only
// touches this function.
export function listAgentTemplates(): readonly AgentTemplate[] {
  return AGENT_TEMPLATES;
}

export function getAgentTemplate(id: string): AgentTemplate | undefined {
  return AGENT_TEMPLATES.find((t) => t.id === id);
}
