import "server-only";

import { spawn, type ChildProcess } from "node:child_process";

import type { AgentMode, AgentModel } from "@/lib/validations/session-schema";

export const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";

// Headless `claude -p` has no UI to surface approval prompts, so any
// mode that prompts (default, or acceptEdits for non-edit tools like
// Bash) silently blocks tool calls. Map both interactive modes to
// bypassPermissions so tools execute; only `plan` keeps its read-only
// guard.
export const PERMISSION_MODE: Record<AgentMode, string> = {
  plan: "plan",
  "auto-edit": "bypassPermissions",
  ask: "bypassPermissions",
};

export type SpawnSpec = {
  cwd: string;
  prompt: string;
  model: AgentModel;
  mode: AgentMode;
  resumeClaudeSessionId?: string | null;
  claudeConfigDir?: string | null;
};

export class ProcessLauncher {
  launch(spec: SpawnSpec): ChildProcess {
    const args = [
      "-p",
      spec.prompt,
      "--output-format",
      "stream-json",
      "--verbose",
      "--model",
      spec.model,
      "--permission-mode",
      PERMISSION_MODE[spec.mode],
    ];
    if (spec.resumeClaudeSessionId) {
      args.push("--resume", spec.resumeClaudeSessionId);
    }

    const env = {
      ...process.env,
      ...(spec.claudeConfigDir
        ? { CLAUDE_CONFIG_DIR: spec.claudeConfigDir }
        : {}),
    };

    return spawn(CLAUDE_BIN, args, {
      cwd: spec.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env,
      // Make claude a process-group leader so the killer can signal the
      // whole group (claude + any tool-call subprocesses) at once.
      detached: true,
    });
  }
}
