import type { AgentExecutionMode } from "@/lib/validations/agent-schema";

export const EXECUTION_MODE_OPTIONS: AgentExecutionMode[] = [
  "plan",
  "execute",
  "ask",
];

export const EXECUTION_MODE_LABEL: Record<AgentExecutionMode, string> = {
  plan: "Plan",
  execute: "Execute",
  ask: "Ask",
};
