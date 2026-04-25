import type { AgentExecutionMode } from "@/lib/validations/agent-schema";
import type { AgentModel } from "@/lib/validations/session-schema";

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

export const MODEL_OPTIONS: AgentModel[] = [
  "claude-opus-4-7",
  "claude-sonnet-4-6",
  "claude-haiku-4-5",
];

export const MODEL_LABEL: Record<AgentModel, string> = {
  "claude-opus-4-7": "Claude Opus 4.7",
  "claude-sonnet-4-6": "Claude Sonnet 4.6",
  "claude-haiku-4-5": "Claude Haiku 4.5",
};
