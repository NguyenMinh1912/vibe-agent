import "server-only";

import { ApiError } from "@/lib/api";
import { findAgentWithProviderById } from "@/server/agents/agent.repository";
import { getHostClient } from "@/server/host";

import { findSessionById } from "../session.repository";

import { shellQuote } from "./shell-quote";

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";

// Drop the user into `claude --resume <id>` inside the session's tmux pane.
// Mirrors the env that the headless run uses, so a custom-provider agent
// keeps its CLAUDE_CONFIG_DIR when the user takes the session interactive —
// without it the resumed CLI would fall back to the default config and lose
// the provider's auth.
export async function resumeAgentInTerminal(sessionId: string): Promise<void> {
  const row = await findSessionById(sessionId);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.tmuxSessionName) {
    throw ApiError.unprocessable("Session is not running");
  }
  if (!row.agentClaudeSessionId) {
    throw ApiError.unprocessable("Session has no headless run to resume");
  }

  const agent = row.agentId
    ? await findAgentWithProviderById(row.agentId)
    : null;
  const configDir = agent?.provider?.claudeConfigDir ?? null;

  const prefix = configDir
    ? `CLAUDE_CONFIG_DIR=${shellQuote(configDir)} `
    : "";
  const cmd = `${prefix}${CLAUDE_BIN} --resume ${row.agentClaudeSessionId}\r`;
  await getHostClient().tmuxSendKeysLiteral(row.tmuxSessionName, cmd);
}
