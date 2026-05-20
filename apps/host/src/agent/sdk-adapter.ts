import type {
  SDKAssistantMessage,
  SDKMessage,
  SDKResultMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";

/**
 * Maps a Claude Agent SDK message to the JSON shape that today's
 * agent_events.payload column already stores — which is the CLI's
 * `--output-format stream-json` line shape. The SDK and CLI share the
 * same wire types for the 4 messages that the web UI and the
 * `extractRunMeta` consumer actually depend on (system/init,
 * assistant, user, result), so this is mostly a passthrough.
 *
 * The SDK does emit a richer set of message types (partial-assistant
 * deltas, status pings, hook events, sub-agent task progress). For now
 * we drop everything outside the core four. Phase 4 can decide which
 * extras are worth persisting per a UI review.
 */
export type StoredAgentEvent =
  | StoredSystemInitEvent
  | StoredAssistantEvent
  | StoredUserEvent
  | StoredResultEvent;

export type StoredSystemInitEvent = {
  type: "system";
  subtype: "init";
  session_id: string;
  cwd: string;
  model: string;
  tools: string[];
  mcp_servers: { name: string; status: string }[];
  permissionMode: string;
  apiKeySource: string;
  claude_code_version: string;
  uuid: string;
};

export type StoredAssistantEvent = {
  type: "assistant";
  message: unknown;
  session_id: string;
  parent_tool_use_id: string | null;
  uuid: string;
};

export type StoredUserEvent = {
  type: "user";
  message: unknown;
  session_id: string;
  parent_tool_use_id: string | null;
  uuid?: string;
};

export type StoredResultEvent = {
  type: "result";
  subtype: string;
  result: string;
  is_error: boolean;
  num_turns: number;
  duration_ms: number;
  duration_api_ms: number;
  total_cost_usd: number;
  stop_reason: string | null;
  session_id: string;
  uuid: string;
};

/**
 * Convert a single SDKMessage to the payload we persist in
 * agent_events. Returns null for message types we don't yet store
 * (partial-assistant deltas, status pings, etc.) — callers should
 * skip those.
 */
export function toStoredAgentEvent(msg: SDKMessage): StoredAgentEvent | null {
  switch (msg.type) {
    case "system":
      return fromSystemMessage(msg);
    case "assistant":
      return fromAssistantMessage(msg);
    case "user":
      return fromUserMessage(msg);
    case "result":
      return fromResultMessage(msg);
    default:
      return null;
  }
}

function fromSystemMessage(
  msg: Extract<SDKMessage, { type: "system" }>,
): StoredSystemInitEvent | null {
  // Only the "init" variant carries the metadata our runtime cares
  // about (session_id for --resume, model, tools, mcp_servers). Other
  // system subtypes (status, session_state_changed, compact_boundary)
  // are dropped for now.
  if (msg.subtype !== "init") return null;
  return {
    type: "system",
    subtype: "init",
    session_id: msg.session_id,
    cwd: msg.cwd,
    model: msg.model,
    tools: msg.tools,
    mcp_servers: msg.mcp_servers,
    permissionMode: msg.permissionMode,
    apiKeySource: msg.apiKeySource,
    claude_code_version: msg.claude_code_version,
    uuid: msg.uuid,
  };
}

function fromAssistantMessage(msg: SDKAssistantMessage): StoredAssistantEvent {
  return {
    type: "assistant",
    message: msg.message,
    session_id: msg.session_id,
    parent_tool_use_id: msg.parent_tool_use_id,
    uuid: msg.uuid,
  };
}

function fromUserMessage(msg: SDKUserMessage): StoredUserEvent {
  return {
    type: "user",
    message: msg.message,
    session_id: msg.session_id ?? "",
    parent_tool_use_id: msg.parent_tool_use_id,
    uuid: msg.uuid,
  };
}

function fromResultMessage(msg: SDKResultMessage): StoredResultEvent {
  const resultText = msg.subtype === "success" ? msg.result : "";
  return {
    type: "result",
    subtype: msg.subtype,
    result: resultText,
    is_error: msg.is_error,
    num_turns: msg.num_turns,
    duration_ms: msg.duration_ms,
    duration_api_ms: msg.duration_api_ms,
    total_cost_usd: msg.total_cost_usd,
    stop_reason: msg.stop_reason,
    session_id: msg.session_id,
    uuid: msg.uuid,
  };
}

/**
 * Pull the same side-channel metadata `extract-meta.ts` extracts from
 * CLI NDJSON lines, but typed against the SDK message union so the
 * compiler enforces field access.
 *
 * Functionally identical to feeding `toStoredAgentEvent(msg)` to
 * `extractRunMeta()` — kept here as a typed entry point for the SDK
 * runner to use directly without going through the JSON intermediate.
 */
export function extractSdkRunMeta(msg: SDKMessage): {
  claudeSessionId?: string;
  assistantText?: string;
  resultText?: string;
} {
  if (msg.type === "system" && msg.subtype === "init") {
    return { claudeSessionId: msg.session_id };
  }
  if (msg.type === "assistant") {
    const text = extractAssistantTextFromBeta(msg.message);
    return text ? { assistantText: text } : {};
  }
  if (msg.type === "result" && msg.subtype === "success") {
    const r = msg.result;
    return typeof r === "string" && r.trim() ? { resultText: r } : {};
  }
  return {};
}

function extractAssistantTextFromBeta(message: unknown): string | undefined {
  if (!message || typeof message !== "object") return undefined;
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return undefined;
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
  return joined || undefined;
}
