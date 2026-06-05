import { homedir } from "node:os";
import { join } from "node:path";

import type {
  CliLaunch,
  CliLaunchArgs,
  CliResumeArgs,
  CliExecutionMode,
  InteractiveCliAdapter,
  ParsedLine,
  StoredEvent,
  TranscriptCoords,
  TranscriptLocator,
} from "./adapter";
import { shellQuote } from "./shell-quote";

// The `codex` binary. Override with CODEX_BIN (mirrors CLAUDE_BIN).
const CODEX_BIN = process.env.CODEX_BIN ?? "codex";

// Env var the per-session config.toml points codex at for the vibe MCP
// bearer token (codex's HTTP MCP only supports bearer-via-env, not arbitrary
// headers — so session-aware vibe tools that need X-Vibe-Session-Id are out
// of scope for codex v1; token-authenticated tools work).
const MCP_TOKEN_ENV = "VIBE_MCP_TOKEN";

// Map the agent's execution mode to codex's sandbox + approval policy
// (the analogue of claude's permission-mode). Codex sandbox values:
// read-only | workspace-write | danger-full-access; approval values:
// untrusted | on-request | never.
const EXECUTION_MODE_TO_POLICY: Record<
  CliExecutionMode,
  { sandbox: string; approval: string }
> = {
  // read-only planning, asks before anything that would escalate
  plan: { sandbox: "read-only", approval: "on-request" },
  // can edit the workspace; the model asks when it needs to escalate
  execute: { sandbox: "workspace-write", approval: "on-request" },
  // conservative: only auto-runs trusted commands, asks for the rest
  ask: { sandbox: "read-only", approval: "untrusted" },
};

/**
 * Adapter for OpenAI's interactive `codex` CLI (runtime id "codex").
 *
 * Launch: `codex -m <model> -s <sandbox> -a <approval> [-c mcp…] "<prompt>"`,
 * with `CODEX_HOME` pointed at a per-session dir (seeded from the provider's
 * base codex home so `auth.json`/`config.toml` carry over). That isolation
 * means the session's `sessions/` tree holds exactly one rollout, so the
 * transcript locator just watches it for the newest `rollout-*.jsonl`.
 *
 * Codex has no `--append-system-prompt`, so the system prompt is prepended
 * to the opening prompt. MCP is wired via `-c mcp_servers.vibe.*` overrides
 * + a bearer-token env var. All codex schema knowledge is confined here.
 */
export const codexAdapter: InteractiveCliAdapter = {
  id: "codex",

  buildLaunch(args: CliLaunchArgs): CliLaunch {
    const homeDir = args.stateDir;
    const baseDir =
      args.configDir && args.configDir.trim().length > 0
        ? args.configDir
        : join(homedir(), ".codex");
    const policy = EXECUTION_MODE_TO_POLICY[args.executionMode];

    const parts = [
      CODEX_BIN,
      "--model",
      shellQuote(args.model),
      "--sandbox",
      policy.sandbox,
      "--ask-for-approval",
      policy.approval,
    ];

    const env: Record<string, string> = { CODEX_HOME: homeDir };

    // Wire the vibe MCP server via -c overrides (no config.toml edit needed):
    // codex reads the bearer token from MCP_TOKEN_ENV at connect time.
    if (args.mcpToken && args.mcpUrl) {
      parts.push(
        "-c",
        shellQuote(`mcp_servers.vibe.url=${JSON.stringify(args.mcpUrl)}`),
        "-c",
        shellQuote(
          `mcp_servers.vibe.bearer_token_env_var=${JSON.stringify(MCP_TOKEN_ENV)}`,
        ),
      );
      env[MCP_TOKEN_ENV] = args.mcpToken;
    }

    // Codex has no system-prompt flag — prepend it to the opening prompt.
    const systemPrompt = args.systemPrompt?.trim();
    const userPrompt = args.prompt.trim();
    const fullPrompt = systemPrompt
      ? `${systemPrompt}\n\n${userPrompt}`
      : userPrompt;
    if (fullPrompt) {
      parts.push(shellQuote(fullPrompt));
    }

    return {
      command: `exec ${parts.join(" ")}`,
      env,
      // Codex mints its own rollout id; discovered from the transcript.
      agentSessionId: null,
      // Seed the isolated CODEX_HOME so auth + provider config carry over.
      seed: { baseDir, homeDir, copy: ["auth.json", "config.toml"] },
    };
  },

  buildResume(args: CliResumeArgs): CliLaunch {
    return {
      command: `exec ${CODEX_BIN} resume ${args.agentSessionId}`,
      env: { CODEX_HOME: args.stateDir },
      agentSessionId: args.agentSessionId,
    };
  },

  locateTranscript(coords: TranscriptCoords): TranscriptLocator {
    // Per-session CODEX_HOME isolation → exactly one rollout under sessions/.
    const home =
      coords.stateDir && coords.stateDir.trim().length > 0
        ? coords.stateDir
        : coords.configDir && coords.configDir.trim().length > 0
          ? coords.configDir
          : join(homedir(), ".codex");
    return {
      kind: "newest-in-dir",
      dir: join(home, "sessions"),
      prefix: "rollout-",
      suffix: ".jsonl",
    };
  },

  parseLine(raw: unknown): ParsedLine | null {
    if (!raw || typeof raw !== "object") return null;
    const d = raw as Record<string, unknown>;
    const payload =
      d.payload && typeof d.payload === "object"
        ? (d.payload as Record<string, unknown>)
        : undefined;

    // session_meta carries codex's own rollout/session id (for resume).
    if (d.type === "session_meta" && payload && typeof payload.id === "string") {
      return { agentSessionId: payload.id };
    }

    if (d.type !== "event_msg" || !payload) return null;

    switch (payload.type) {
      case "task_started":
        return { status: "running" };
      case "task_complete": {
        const last =
          typeof payload.last_agent_message === "string"
            ? payload.last_agent_message
            : null;
        return { status: "succeeded", turnText: last };
      }
      case "user_message": {
        const text =
          typeof payload.message === "string" ? payload.message : "";
        return { event: textEvent("user", text), status: "running" };
      }
      case "agent_message": {
        const text =
          typeof payload.message === "string" ? payload.message : "";
        // Timeline event only; the turn's comment text comes from the
        // task_complete marker's `last_agent_message`.
        return { event: textEvent("assistant", text) };
      }
      default:
        return null;
    }
  },
};

// Build a canonical stored event from codex's flat message text, shaped like
// the claude/SDK timeline events (role + content text block) the web
// timeline + event store already understand.
function textEvent(type: "assistant" | "user", text: string): StoredEvent {
  return {
    type,
    message: {
      role: type,
      content: [{ type: "text", text }],
    },
    session_id: "",
    parent_tool_use_id: null,
    uuid: "",
  };
}
