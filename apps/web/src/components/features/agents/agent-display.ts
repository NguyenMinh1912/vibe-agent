import type {
  AgentExecutionMode,
  CliPermissionMode,
} from "@/lib/validations/agent-schema";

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

export const CLI_PERMISSION_MODE_OPTIONS: CliPermissionMode[] = [
  "acceptEdits",
  "auto",
  "bypassPermissions",
  "default",
  "dontAsk",
  "plan",
];

export const CLI_PERMISSION_MODE_LABEL: Record<CliPermissionMode, string> = {
  acceptEdits: "Accept Edits",
  auto: "Auto",
  bypassPermissions: "Bypass Permissions",
  default: "Default",
  dontAsk: "Don't Ask",
  plan: "Plan",
};
