import { homedir } from "node:os";
import { join } from "node:path";

import type {
  CliLaunch,
  CliLaunchArgs,
  CliResumeArgs,
  CliExecutionMode,
  CliPermissionMode,
  CliTurnStatus,
  InteractiveCliAdapter,
  ParsedLine,
  StoredEvent,
  TranscriptCoords,
  TranscriptLocator,
} from "./adapter";
import { shellQuote } from "./shell-quote";

// The interactive `claude` binary. Override with CLAUDE_BIN.
const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";

// Fallback mapping when cliPermissionMode is not explicitly set:
//   plan    → plan        (read-only planning)
//   execute → acceptEdits (auto-accept file edits, still prompts for risky tools)
//   ask     → default     (prompt in the TUI for approvals)
const EXECUTION_MODE_TO_PERMISSION: Record<CliExecutionMode, CliPermissionMode> =
  {
    plan: "plan",
    execute: "acceptEdits",
    ask: "default",
  };

/**
 * Adapter for the interactive `claude` CLI (runtime id "cli"). Extracted
 * verbatim-equivalent from the former claude-specific
 * `cli-launch.ts` / `cli-transcript.ts` / `cli-finalize.ts` logic.
 */
export const claudeAdapter: InteractiveCliAdapter = {
  id: "cli",

  buildLaunch(args: CliLaunchArgs): CliLaunch {
    const permissionMode =
      args.cliPermissionMode ?? EXECUTION_MODE_TO_PERMISSION[args.executionMode];

    const parts = [
      CLAUDE_BIN,
      "--session-id",
      args.sessionId,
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
    const env = args.configDir
      ? { CLAUDE_CONFIG_DIR: args.configDir }
      : undefined;

    return { command, env, agentSessionId: args.sessionId };
  },

  buildResume(args: CliResumeArgs): CliLaunch {
    const command = `exec ${CLAUDE_BIN} --resume ${args.agentSessionId}`;
    const env = args.configDir
      ? { CLAUDE_CONFIG_DIR: args.configDir }
      : undefined;
    return { command, env, agentSessionId: args.agentSessionId };
  },

  locateTranscript(coords: TranscriptCoords): TranscriptLocator {
    const base =
      coords.configDir && coords.configDir.trim().length > 0
        ? coords.configDir
        : join(homedir(), ".claude");
    // claude encodes the project dir by replacing every non-alphanumeric
    // char in the absolute cwd with "-" (so "/" and "." both become "-").
    const slug = coords.cwd.replace(/[^a-zA-Z0-9]/g, "-");
    const path = join(base, "projects", slug, `${coords.agentSessionId}.jsonl`);
    return { kind: "file", path };
  },

  parseLine(raw: unknown): ParsedLine | null {
    if (!raw || typeof raw !== "object") return null;
    const d = raw as Record<string, unknown>;
    const type = d.type;

    // claude's auto-generated session title, refined as the chat grows.
    if (type === "ai-title" && typeof d.aiTitle === "string") {
      return { title: d.aiTitle };
    }

    if (type === "assistant" && d.message) {
      const status = deriveStatus(d.message);
      return {
        event: toStored("assistant", d),
        status,
        // claude writes each content block of one response as its own line,
        // all sharing the same stop_reason; only the end-of-turn lines carry
        // the final message text we comment with.
        turnText: status === "succeeded" ? extractText(d.message) : null,
      };
    }

    if (type === "user" && d.message) {
      return {
        event: toStored("user", d),
        status: isUserPrompt(d.message) ? "running" : null,
      };
    }

    return null;
  },
};

function toStored(type: "assistant" | "user", d: Record<string, unknown>): StoredEvent {
  return {
    type,
    message: d.message,
    session_id: typeof d.sessionId === "string" ? d.sessionId : "",
    parent_tool_use_id: null,
    uuid: typeof d.uuid === "string" ? d.uuid : "",
  };
}

// assistant + stop_reason end_turn/stop_sequence → succeeded; else running.
function deriveStatus(message: unknown): CliTurnStatus {
  const stopReason = (message as { stop_reason?: unknown } | undefined)
    ?.stop_reason;
  return stopReason === "end_turn" || stopReason === "stop_sequence"
    ? "succeeded"
    : "running";
}

function extractText(message: unknown): string | null {
  if (!message || typeof message !== "object") return null;
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return null;
  const parts: string[] = [];
  for (const block of content) {
    if (
      block &&
      typeof block === "object" &&
      (block as { type?: string }).type === "text" &&
      typeof (block as { text?: string }).text === "string"
    ) {
      parts.push((block as { text: string }).text);
    }
  }
  const joined = parts.join("\n").trim();
  return joined || null;
}

// True when a `user` event is a real user turn (carries text) rather than a
// tool_result the agent fed back to itself.
function isUserPrompt(message: unknown): boolean {
  if (!message || typeof message !== "object") return false;
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content.trim().length > 0;
  if (Array.isArray(content)) {
    return content.some(
      (b) =>
        typeof b === "string" ||
        (b && typeof b === "object" && (b as { type?: unknown }).type === "text"),
    );
  }
  return false;
}
