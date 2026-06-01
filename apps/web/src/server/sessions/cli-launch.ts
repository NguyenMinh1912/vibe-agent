import "server-only";

import { randomUUID } from "node:crypto";

import type {
  AgentExecutionMode,
  CliPermissionMode,
} from "@/lib/validations/agent-schema";
import type { RenderedMcpConfig } from "@/server/agents/mcp.service";

import { shellQuote } from "./agent/shell-quote";

/**
 * Builds the shell command (and env) that launches the interactive
 * `claude` CLI as a session's PTY process, for agents whose runtime is
 * "cli". The command is handed to `/bin/sh -c` by ProcessHost, so every
 * interpolated value is single-quote escaped.
 *
 * Mirrors the auth/flags the headless SDK run uses: model, a
 * permission-mode derived from the agent's execution mode (or overridden
 * via cliPermissionMode), an optional appended system prompt, and an
 * optional MCP config passed inline as a JSON string (no temp file). A
 * fixed `--session-id` is generated so the caller can persist it for
 * resume + transcript discovery.
 */

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";

// Fallback mapping when cliPermissionMode is not explicitly set:
//   plan    → plan        (read-only planning)
//   execute → acceptEdits (auto-accept file edits, still prompts for risky tools)
//   ask     → default     (prompt in the TUI for approvals)
const EXECUTION_MODE_TO_PERMISSION: Record<AgentExecutionMode, CliPermissionMode> = {
  plan: "plan",
  execute: "acceptEdits",
  ask: "default",
};

export type CliLaunch = {
  /** Command for `/bin/sh -c` (uses `exec` so claude owns the PTY pid). */
  command: string;
  /** Extra env merged onto the host env, or undefined to inherit as-is. */
  env?: Record<string, string>;
  /** The `--session-id` UUID, to persist on the session for resume/discovery. */
  claudeSessionId: string;
};

export function buildCliSessionLaunch(args: {
  model: string;
  executionMode: AgentExecutionMode;
  /** When set, overrides the permission mode derived from executionMode. */
  cliPermissionMode?: CliPermissionMode | null;
  prompt: string;
  systemPrompt?: string | null;
  mcpConfig?: RenderedMcpConfig | null;
  claudeConfigDir?: string | null;
}): CliLaunch {
  const claudeSessionId = randomUUID();
  const permissionMode =
    args.cliPermissionMode ?? EXECUTION_MODE_TO_PERMISSION[args.executionMode];

  const parts = [
    CLAUDE_BIN,
    "--session-id",
    claudeSessionId,
    "--model",
    shellQuote(args.model),
    "--permission-mode",
    permissionMode,
  ];

  const systemPrompt = args.systemPrompt?.trim();
  if (systemPrompt) {
    parts.push("--append-system-prompt", shellQuote(systemPrompt));
  }

  if (args.mcpConfig) {
    parts.push(
      "--mcp-config",
      shellQuote(JSON.stringify(args.mcpConfig)),
      "--strict-mcp-config",
    );
  }

  const prompt = args.prompt.trim();
  if (prompt) {
    parts.push(shellQuote(prompt));
  }

  const command = `exec ${parts.join(" ")}`;
  const env = args.claudeConfigDir
    ? { CLAUDE_CONFIG_DIR: args.claudeConfigDir }
    : undefined;

  return { command, env, claudeSessionId };
}

/**
 * Builds the launch for *resuming* an existing claude CLI session by id
 * (`claude --resume <id>`). Used to transparently revive a CLI session's
 * PTY after the owning process restarted (VIBE-318): a fresh PTY resumes
 * the same conversation in the same worktree, so the user keeps their
 * context instead of having to start over.
 *
 * Mirrors `resumeAgentInTerminal`'s env handling so a custom-provider
 * agent keeps its `CLAUDE_CONFIG_DIR` (and thus its auth) on resume.
 */
export function buildCliResumeLaunch(args: {
  claudeSessionId: string;
  claudeConfigDir?: string | null;
}): CliLaunch {
  const command = `exec ${CLAUDE_BIN} --resume ${args.claudeSessionId}`;
  const env = args.claudeConfigDir
    ? { CLAUDE_CONFIG_DIR: args.claudeConfigDir }
    : undefined;
  return { command, env, claudeSessionId: args.claudeSessionId };
}
