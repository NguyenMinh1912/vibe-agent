import { chmod, writeFile } from "node:fs/promises";

import type {
  AgentLaunchRequest,
  AgentLaunchResponse,
  AgentMode,
} from "@vibe/host-protocol";

import { shellQuote } from "../lib/shell-quote";
import { tmuxNewSession } from "../tmux";

export const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";

// Headless `claude -p` has no UI to surface approval prompts, so any
// mode that prompts (default, or acceptEdits for non-edit tools like
// Bash) silently blocks tool calls. Map both interactive modes to
// bypassPermissions so tools execute; only `plan` keeps its read-only
// guard.
const PERMISSION_MODE: Record<AgentMode, string> = {
  plan: "plan",
  "auto-edit": "bypassPermissions",
  ask: "bypassPermissions",
};

// Agent-tmux session names are prefixed with the issue key for
// at-a-glance identification. The session-UUID slice disambiguates
// concurrent agent runs for the same issue.
function tmuxAgentName(issueKey: string, sessionId: string): string {
  return `vibeag-${issueKey}-${sessionId.slice(0, 8)}`;
}

function runPaths(sessionId: string) {
  return {
    ndjsonPath: `/tmp/vibe-agent-${sessionId}.ndjson`,
    errPath: `/tmp/vibe-agent-${sessionId}.err`,
    exitPath: `/tmp/vibe-agent-${sessionId}.exit`,
    scriptPath: `/tmp/vibe-agent-${sessionId}.sh`,
    promptPath: `/tmp/vibe-agent-${sessionId}.prompt`,
    mcpConfigPath: `/tmp/vibe-agent-${sessionId}.mcp.json`,
    systemPromptPath: `/tmp/vibe-agent-${sessionId}.system-prompt`,
  };
}

/**
 * Spawn the claude CLI inside a dedicated tmux session so the agent
 * process survives web-process restarts. NDJSON output is redirected to
 * a file which a separate `tail -f` reads back into the parser; the exit
 * code is written to a sentinel file the runner polls for completion.
 */
export async function launchAgent(
  spec: AgentLaunchRequest,
): Promise<AgentLaunchResponse> {
  const tmuxName = tmuxAgentName(spec.issueKey, spec.sessionId);
  const paths = runPaths(spec.sessionId);

  // Write the prompt to its own file. The script reads it back via
  // $(cat …), which sidesteps shell-quoting hazards entirely — bash
  // never re-parses the contents because they're command-substituted
  // into a double-quoted argument.
  await writeFile(paths.promptPath, spec.prompt, "utf8");
  // Pre-create the output sinks so the runner's `tail -f` can attach
  // before the script's redirection opens them. Bash's `>` truncates
  // in place, preserving the inode tail is following.
  await writeFile(paths.ndjsonPath, "", "utf8");
  await writeFile(paths.errPath, "", "utf8");

  const claudeBin = shellQuote(CLAUDE_BIN);
  const promptPathQ = shellQuote(paths.promptPath);
  const modelQ = shellQuote(spec.model);
  const modeQ = shellQuote(PERMISSION_MODE[spec.mode]);
  const ndjsonQ = shellQuote(paths.ndjsonPath);
  const errQ = shellQuote(paths.errPath);
  const exitQ = shellQuote(paths.exitPath);
  const resumeArg = spec.resumeClaudeSessionId
    ? ` --resume ${shellQuote(spec.resumeClaudeSessionId)}`
    : "";
  const envPrefix = spec.claudeConfigDir
    ? `CLAUDE_CONFIG_DIR=${shellQuote(spec.claudeConfigDir)} `
    : "";

  let mcpArg = "";
  if (spec.mcpConfig) {
    await writeFile(
      paths.mcpConfigPath,
      JSON.stringify(spec.mcpConfig, null, 2),
      "utf8",
    );
    // 0600 — the file holds a bearer token for the web app's MCP endpoint.
    await chmod(paths.mcpConfigPath, 0o600);
    mcpArg =
      ` --mcp-config ${shellQuote(paths.mcpConfigPath)}` +
      ` --strict-mcp-config`;
  }

  // Per-agent system prompt is appended to Claude Code's default so the
  // built-in tool/safety context still applies. Read back via $(cat …)
  // for the same shell-quoting reason as the user prompt.
  let systemPromptArg = "";
  if (spec.systemPrompt && spec.systemPrompt.trim().length > 0) {
    await writeFile(paths.systemPromptPath, spec.systemPrompt, "utf8");
    systemPromptArg =
      ` --append-system-prompt "$(cat ${shellQuote(paths.systemPromptPath)})"`;
  }

  // Headless `claude -p` has no UI to answer AskUserQuestion, so the
  // model's call errors out and the run dies. Tell Claude the tool is
  // unavailable so it picks another path (making a decision itself or
  // posting a comment via the MCP add_issue_comment tool).
  const script =
    `#!/bin/bash\n` +
    `${envPrefix}${claudeBin} \\\n` +
    `  -p "$(cat ${promptPathQ})" \\\n` +
    `  --output-format stream-json \\\n` +
    `  --verbose \\\n` +
    `  --model ${modelQ} \\\n` +
    `  --permission-mode ${modeQ} \\\n` +
    `  --disallowedTools AskUserQuestion${resumeArg}${mcpArg}${systemPromptArg} \\\n` +
    `  > ${ndjsonQ} 2> ${errQ}\n` +
    `echo $? > ${exitQ}\n`;

  await writeFile(paths.scriptPath, script, "utf8");
  await chmod(paths.scriptPath, 0o755);

  await tmuxNewSession({
    name: tmuxName,
    cwd: spec.cwd,
    command: paths.scriptPath,
  });

  return { tmuxName, ...paths };
}
