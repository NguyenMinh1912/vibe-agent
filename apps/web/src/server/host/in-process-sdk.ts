import "server-only";

import {
  query,
  type Options as SdkOptions,
  type Query,
  type SDKAssistantMessage,
  type SDKControlGetContextUsageResponse,
  type SDKMessage,
  type SDKResultMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type {
  AgentLaunchRequest,
  AgentRunChunk,
  AgentRunResponse,
} from "@vibe/host-protocol";

/**
 * In-process counterpart to `apps/host/src/agent/sdk-runner.ts`. Used
 * when no separate host process is running.
 *
 * Drives `query()` directly inside the web process and yields chunks
 * through an async generator with the shape `AgentRunner.attachToRun`
 * already consumes — persistence flows through the normal
 * `store.append` (Postgres).
 *
 * No SQLite, no tmux. Cancel = AbortController.abort(). The run dies
 * with the web process; on restart, the reconciler marks orphaned
 * sessions as failed (VIBE-178).
 */

// Same mode mapping as the legacy launcher: headless query() has no UI
// for approval prompts, so non-plan modes use bypassPermissions.
const PERMISSION_MODE: Record<
  AgentLaunchRequest["mode"],
  "plan" | "bypassPermissions"
> = {
  plan: "plan",
  "auto-edit": "bypassPermissions",
  ask: "bypassPermissions",
};

type SdkRunEntry = {
  sessionId: string;
  processName: string;
  abort: AbortController;
  startedAt: number;
  cancelled: boolean;
  queue: AgentRunChunk[];
  waiters: Array<(c: AgentRunChunk | null) => void>;
  closed: boolean;
  /**
   * Live `Query` handle, set once `runQuery` enters its loop and
   * nulled when the entry closes. Used by `getContextUsageInProcess`
   * to call the SDK's `/context` equivalent.
   */
  queryHandle: Query | null;
};

const sdkRuns = new Map<string, SdkRunEntry>();

export function isSdkRunActiveInProcess(sessionId: string): boolean {
  return sdkRuns.has(sessionId);
}

export function listSdkRunsInProcess(): {
  sessionId: string;
  processName: string;
  startedAt: number;
}[] {
  return Array.from(sdkRuns.values()).map((e) => ({
    sessionId: e.sessionId,
    processName: e.processName,
    startedAt: e.startedAt,
  }));
}

export async function cancelSdkRunInProcess(sessionId: string): Promise<void> {
  const entry = sdkRuns.get(sessionId);
  if (!entry) return;
  entry.cancelled = true;
  entry.abort.abort();
}

export async function startSdkAgentRunInProcess(
  spec: AgentLaunchRequest,
): Promise<AgentRunResponse> {
  if (sdkRuns.has(spec.sessionId)) {
    throw new Error(`agent run already active for session ${spec.sessionId}`);
  }
  const processName = `vibesdk-${spec.issueKey}-${spec.sessionId.slice(0, 8)}`;
  const abort = new AbortController();
  const entry: SdkRunEntry = {
    sessionId: spec.sessionId,
    processName,
    abort,
    startedAt: Date.now(),
    cancelled: false,
    queue: [],
    waiters: [],
    closed: false,
    queryHandle: null,
  };
  sdkRuns.set(spec.sessionId, entry);

  // Drive the query() loop in the background. We return synchronously
  // so the runner can record the processName and call `attachToRun`,
  // which then subscribes via `inProcessStreamAgentRun` and starts
  // consuming the chunks this loop is about to push.
  void runQuery(spec, entry);

  return {
    processName,
    ndjsonPath: "",
    errPath: "",
    exitPath: "",
    scriptPath: "",
    promptPath: "",
    mcpConfigPath: "",
    systemPromptPath: "",
  };
}

/**
 * Async generator the in-process runner reads from. Mirrors the CLI
 * variant's `inProcessStreamAgentRun`: yields one `kind: "event"`
 * chunk per persisted message, then a terminal `kind: "run_status"`
 * chunk on finalize/abort, then returns.
 */
export async function* inProcessStreamSdkRun(
  sessionId: string,
  signal: AbortSignal,
): AsyncGenerator<AgentRunChunk, void, unknown> {
  const entry = sdkRuns.get(sessionId);
  if (!entry) {
    throw new Error(`no active sdk agent run for ${sessionId}`);
  }

  const onAbort = (): void => closeEntry(entry);
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    while (true) {
      if (entry.queue.length > 0) {
        yield entry.queue.shift()!;
        continue;
      }
      if (entry.closed) return;
      const next = await new Promise<AgentRunChunk | null>((resolve) => {
        entry.waiters.push(resolve);
      });
      if (next === null) return;
      yield next;
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    // Drop the entry now that the consumer has finished draining.
    // Safe to call multiple times — Map.delete is a no-op on missing
    // keys, and the runQuery loop has already closed the entry.
    sdkRuns.delete(sessionId);
  }
}

function push(entry: SdkRunEntry, chunk: AgentRunChunk): void {
  if (entry.closed) return;
  const w = entry.waiters.shift();
  if (w) w(chunk);
  else entry.queue.push(chunk);
}

function closeEntry(entry: SdkRunEntry): void {
  if (entry.closed) return;
  entry.closed = true;
  entry.queryHandle = null;
  while (entry.waiters.length) entry.waiters.shift()!(null);
}

/**
 * Live context-window breakdown from the SDK — same data the
 * `/context` slash command shows. Returns null when no run is active
 * for the session, or when the SDK rejects the request (mid-cleanup
 * race). Mirrors `SdkRunController.getContextUsage` on the apps/host
 * side.
 */
export async function getSdkContextUsageInProcess(
  sessionId: string,
): Promise<SDKControlGetContextUsageResponse | null> {
  const entry = sdkRuns.get(sessionId);
  if (!entry || entry.closed || !entry.queryHandle) return null;
  try {
    return await entry.queryHandle.getContextUsage();
  } catch (err) {
    console.error(
      `[in-process-sdk ${sessionId}] getContextUsage failed:`,
      err,
    );
    return null;
  }
}

async function runQuery(
  spec: AgentLaunchRequest,
  entry: SdkRunEntry,
): Promise<void> {
  let offset = 0;
  let claudeSessionId: string | undefined;
  let lastAssistantText: string | undefined;
  let resultText: string | undefined;
  let errorMessage: string | null = null;

  try {
    const q = query({
      prompt: spec.prompt,
      options: buildOptions(spec, entry.abort),
    });
    entry.queryHandle = q;
    for await (const msg of q as AsyncIterable<SDKMessage>) {
      if (entry.cancelled) break;
      const stored = toStoredEvent(msg);
      if (stored == null) continue;
      offset += 1;

      const meta = extractMeta(msg);
      if (meta.claudeSessionId) claudeSessionId = meta.claudeSessionId;
      if (meta.assistantText) lastAssistantText = meta.assistantText;
      if (meta.resultText) resultText = meta.resultText;

      push(entry, { kind: "event", raw: stored, endOffset: offset });
    }
  } catch (err) {
    if (!entry.cancelled) {
      errorMessage =
        err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    }
  }

  const status = entry.cancelled
    ? ("cancelled" as const)
    : errorMessage
      ? ("failed" as const)
      : ("succeeded" as const);

  push(entry, {
    kind: "run_status",
    status,
    exitCode: errorMessage ? 1 : 0,
    reason: "sentinel",
    claudeSessionId: claudeSessionId ?? null,
    lastAssistantText: lastAssistantText ?? null,
    resultText: resultText ?? null,
    stderr: errorMessage ?? "",
  });
  closeEntry(entry);
  // Entry stays in the registry until the consumer's generator
  // returns — same pattern as the CLI path. A fast `query()` can
  // finalize before the consumer attaches; without this, the
  // consumer's `isSdkRunActiveInProcess` lookup misses and the queued
  // chunks are dropped.
}

function buildOptions(
  spec: AgentLaunchRequest,
  abort: AbortController,
): SdkOptions {
  const sysAppend = spec.systemPrompt?.trim();
  return {
    cwd: spec.cwd,
    model: spec.model,
    permissionMode: PERMISSION_MODE[spec.mode],
    tools: { type: "preset", preset: "claude_code" },
    systemPrompt: sysAppend
      ? { type: "preset", preset: "claude_code", append: sysAppend }
      : { type: "preset", preset: "claude_code" },
    disallowedTools: ["AskUserQuestion"],
    settingSources: ["project"],
    resume: spec.resumeClaudeSessionId ?? undefined,
    mcpServers: extractMcpServers(spec.mcpConfig),
    abortController: abort,
    env: buildEnv(spec.claudeConfigDir, spec.credentialEnv),
  };
}

function buildEnv(
  configDir: string | null | undefined,
  overrides: Record<string, string | null> | null | undefined,
): Record<string, string | undefined> | undefined {
  if (!configDir && !overrides) return undefined;
  const env: Record<string, string | undefined> = { ...process.env };
  if (configDir) env.CLAUDE_CONFIG_DIR = configDir;
  if (overrides) {
    for (const key of Object.keys(overrides)) {
      const value = overrides[key];
      if (value === null || value === undefined) delete env[key];
      else if (typeof value === "string") env[key] = value;
    }
  }
  return env;
}

function extractMcpServers(raw: unknown): SdkOptions["mcpServers"] {
  if (!raw || typeof raw !== "object") return undefined;
  const servers = (raw as { mcpServers?: unknown }).mcpServers;
  if (!servers || typeof servers !== "object") return undefined;
  return servers as SdkOptions["mcpServers"];
}

// ---- Adapter (mirrors apps/host/src/agent/sdk-adapter.ts) ----------
// Duplicated rather than imported so the apps/web ↔ apps/host
// boundary stays one-way. If a third consumer appears, extract to a
// shared package.

type StoredAgentEvent =
  | {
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
    }
  | {
      type: "assistant";
      message: unknown;
      session_id: string;
      parent_tool_use_id: string | null;
      uuid: string;
    }
  | {
      type: "user";
      message: unknown;
      session_id: string;
      parent_tool_use_id: string | null;
      uuid?: string;
    }
  | {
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

function toStoredEvent(msg: SDKMessage): StoredAgentEvent | null {
  switch (msg.type) {
    case "system":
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
    case "assistant": {
      const m = msg as SDKAssistantMessage;
      return {
        type: "assistant",
        message: m.message,
        session_id: m.session_id,
        parent_tool_use_id: m.parent_tool_use_id,
        uuid: m.uuid,
      };
    }
    case "user": {
      const m = msg as SDKUserMessage;
      return {
        type: "user",
        message: m.message,
        session_id: m.session_id ?? "",
        parent_tool_use_id: m.parent_tool_use_id,
        uuid: m.uuid,
      };
    }
    case "result": {
      const m = msg as SDKResultMessage;
      const resultText = m.subtype === "success" ? m.result : "";
      return {
        type: "result",
        subtype: m.subtype,
        result: resultText,
        is_error: m.is_error,
        num_turns: m.num_turns,
        duration_ms: m.duration_ms,
        duration_api_ms: m.duration_api_ms,
        total_cost_usd: m.total_cost_usd,
        stop_reason: m.stop_reason,
        session_id: m.session_id,
        uuid: m.uuid,
      };
    }
    default:
      return null;
  }
}

function extractMeta(msg: SDKMessage): {
  claudeSessionId?: string;
  assistantText?: string;
  resultText?: string;
} {
  if (msg.type === "system" && msg.subtype === "init") {
    return { claudeSessionId: msg.session_id };
  }
  if (msg.type === "assistant") {
    const text = extractAssistantText(msg.message);
    return text ? { assistantText: text } : {};
  }
  if (msg.type === "result" && msg.subtype === "success") {
    const r = msg.result;
    return typeof r === "string" && r.trim() ? { resultText: r } : {};
  }
  return {};
}

function extractAssistantText(message: unknown): string | undefined {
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
