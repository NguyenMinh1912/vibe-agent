// Mapper from raw Claude Code stream-json events into UI-friendly transcript
// items. The CLI emits NDJSON events of the form:
//   { type: "system", subtype: "init", session_id, model, tools, ... }
//   { type: "user",   message: { role, content: [{ type: "text"|"tool_result", ... }] } }
//   { type: "assistant", message: { role, content: [{ type: "text"|"tool_use", ... }] } }
//   { type: "result", subtype: "success"|"error_*", result, total_cost_usd, duration_ms, ... }
//
// We turn each event into one or more transcript items so the UI can render
// them as chat-style bubbles, tool-call cards, and run summaries. Tool calls
// and their results are merged into a single `tool_call` item so the UI can
// show them as one collapsible card.

export type ToolResult = {
  content: string;
  isError: boolean;
};

export type TranscriptItem =
  | {
      kind: "system";
      id: string;
      sessionId?: string;
      model?: string;
      cwd?: string;
      tools?: string[];
    }
  | {
      kind: "user_text";
      id: string;
      text: string;
    }
  | {
      kind: "assistant_text";
      id: string;
      text: string;
    }
  | {
      kind: "tool_call";
      id: string;
      toolUseId: string;
      name: string;
      input: unknown;
      result?: ToolResult;
    }
  | {
      kind: "tool_result_orphan";
      id: string;
      toolUseId: string;
      content: string;
      isError: boolean;
    }
  | {
      kind: "result";
      id: string;
      subtype: string;
      text: string | null;
      isError: boolean;
      durationMs?: number;
      totalCostUsd?: number;
      numTurns?: number;
    }
  | {
      kind: "error";
      id: string;
      message: string;
    };

type RawItem =
  | TranscriptItem
  | {
      kind: "_tool_use";
      id: string;
      toolUseId: string;
      name: string;
      input: unknown;
    }
  | {
      kind: "_tool_result";
      id: string;
      toolUseId: string;
      content: string;
      isError: boolean;
    };

type Json = Record<string, unknown> | unknown[] | string | number | boolean | null;

function asString(v: unknown): string {
  if (typeof v === "string") return v;
  if (v == null) return "";
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function flattenContent(
  content: unknown,
): Array<{ type: string; [k: string]: unknown }> {
  if (!Array.isArray(content)) return [];
  return content.filter(
    (b): b is { type: string; [k: string]: unknown } =>
      typeof b === "object" && b !== null && typeof (b as { type?: unknown }).type === "string",
  );
}

/**
 * Map a single stream-json event into zero or more raw items. Tool uses and
 * results are emitted as private kinds (`_tool_use`, `_tool_result`) so the
 * pairing pass can merge them.
 */
function mapAgentEventRaw(raw: unknown, baseId: string): RawItem[] {
  if (!raw || typeof raw !== "object") return [];
  const ev = raw as { type?: string; subtype?: string } & Record<string, Json>;

  if (ev.type === "system") {
    return [
      {
        kind: "system",
        id: baseId,
        sessionId: typeof ev.session_id === "string" ? ev.session_id : undefined,
        model: typeof ev.model === "string" ? ev.model : undefined,
        cwd: typeof ev.cwd === "string" ? ev.cwd : undefined,
        tools: Array.isArray(ev.tools)
          ? (ev.tools as unknown[]).filter((t): t is string => typeof t === "string")
          : undefined,
      },
    ];
  }

  if (ev.type === "user" || ev.type === "assistant") {
    const msg = (ev as { message?: { content?: unknown } }).message;
    const blocks = flattenContent(msg?.content);
    const items: RawItem[] = [];
    blocks.forEach((b, i) => {
      const id = `${baseId}-${i}`;
      if (b.type === "text" && typeof b.text === "string") {
        items.push({
          kind: ev.type === "user" ? "user_text" : "assistant_text",
          id,
          text: b.text,
        });
      } else if (b.type === "tool_use") {
        items.push({
          kind: "_tool_use",
          id,
          toolUseId: typeof b.id === "string" ? b.id : id,
          name: typeof b.name === "string" ? b.name : "tool",
          input: b.input ?? null,
        });
      } else if (b.type === "tool_result") {
        items.push({
          kind: "_tool_result",
          id,
          toolUseId: typeof b.tool_use_id === "string" ? b.tool_use_id : id,
          content: asString(b.content),
          isError: b.is_error === true,
        });
      }
    });
    return items;
  }

  if (ev.type === "result") {
    return [
      {
        kind: "result",
        id: baseId,
        subtype: typeof ev.subtype === "string" ? ev.subtype : "unknown",
        text: typeof ev.result === "string" ? ev.result : null,
        isError:
          typeof ev.subtype === "string" && ev.subtype.startsWith("error_"),
        durationMs:
          typeof ev.duration_ms === "number" ? ev.duration_ms : undefined,
        totalCostUsd:
          typeof ev.total_cost_usd === "number"
            ? ev.total_cost_usd
            : undefined,
        numTurns: typeof ev.num_turns === "number" ? ev.num_turns : undefined,
      },
    ];
  }

  if (ev.type === "error") {
    return [
      {
        kind: "error",
        id: baseId,
        message:
          typeof ev.message === "string" ? ev.message : asString(ev),
      },
    ];
  }

  return [];
}

export type AgentTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
  // Total prompt processed for the latest assistant turn — what the model
  // sees as "context" right now. cache_read tokens count: they're still in
  // context even though the prompt cache covered them.
  contextTokens: number;
};

export type AgentTodoItem = {
  content: string;
  activeForm?: string;
  status: string;
};

export type AgentSummary = {
  model?: string;
  tokens: AgentTokenUsage | null;
  todos: AgentTodoItem[] | null;
};

// Source: https://platform.claude.com/docs/en/about-claude/models/overview
const MODEL_CONTEXT_WINDOWS: Record<string, number> = {
  "claude-opus-4-8": 1_000_000,
  "claude-opus-4-7": 1_000_000,
  "claude-opus-4-6": 1_000_000,
  "claude-opus-4-5": 200_000,
  "claude-opus-4-1": 200_000,
  "claude-opus-4-0": 200_000,
  "claude-sonnet-4-6": 1_000_000,
  "claude-sonnet-4-5": 200_000,
  "claude-sonnet-4-0": 200_000,
  "claude-haiku-4-5": 200_000,
};

export function getModelContextWindow(model?: string): number {
  if (!model) return 200_000;
  if (MODEL_CONTEXT_WINDOWS[model]) return MODEL_CONTEXT_WINDOWS[model];
  // Stream-json may emit dated suffixes like "claude-opus-4-7-20251231".
  for (const key of Object.keys(MODEL_CONTEXT_WINDOWS)) {
    if (model.startsWith(key)) return MODEL_CONTEXT_WINDOWS[key];
  }
  return 200_000;
}

function numberOr(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function extractTodos(input: unknown): AgentTodoItem[] | null {
  if (!input || typeof input !== "object") return null;
  const todosRaw = (input as { todos?: unknown }).todos;
  if (!Array.isArray(todosRaw)) return null;
  const out: AgentTodoItem[] = [];
  for (const raw of todosRaw) {
    if (!raw || typeof raw !== "object") continue;
    const t = raw as Record<string, unknown>;
    const content = typeof t.content === "string" ? t.content : "";
    const activeForm = typeof t.activeForm === "string" ? t.activeForm : undefined;
    if (!content && !activeForm) continue;
    out.push({
      content,
      activeForm,
      status: typeof t.status === "string" ? t.status : "pending",
    });
  }
  return out;
}

/**
 * Walk raw stream-json events and pull out a live snapshot: latest model,
 * latest assistant token usage, and latest TodoWrite todo list. Used by the
 * agent panel header to surface context-window pressure and task progress.
 */
export function computeAgentSummary(
  events: Array<{ seq: number; event: unknown }>,
): AgentSummary {
  let model: string | undefined;
  let tokens: AgentTokenUsage | null = null;
  let todos: AgentTodoItem[] | null = null;

  for (const { event } of events) {
    if (!event || typeof event !== "object") continue;
    const ev = event as { type?: string } & Record<string, unknown>;

    if (ev.type === "system" && typeof ev.model === "string") {
      model = ev.model;
      continue;
    }

    if (ev.type !== "assistant") continue;
    const msg = ev.message as
      | { content?: unknown; usage?: Record<string, unknown> }
      | undefined;

    if (msg?.usage) {
      const u = msg.usage;
      const input = numberOr(u.input_tokens, 0);
      const output = numberOr(u.output_tokens, 0);
      const cacheCreate = numberOr(u.cache_creation_input_tokens, 0);
      const cacheRead = numberOr(u.cache_read_input_tokens, 0);
      tokens = {
        inputTokens: input,
        outputTokens: output,
        cacheCreationInputTokens: cacheCreate,
        cacheReadInputTokens: cacheRead,
        contextTokens: input + cacheCreate + cacheRead,
      };
    }

    const blocks = flattenContent(msg?.content);
    for (const b of blocks) {
      if (b.type !== "tool_use") continue;
      if (b.name !== "TodoWrite") continue;
      const next = extractTodos((b as { input?: unknown }).input);
      if (next) todos = next;
    }
  }

  return { model, tokens, todos };
}

export function mapAgentEvents(
  events: Array<{ id?: string; seq: number; event: unknown }>,
): TranscriptItem[] {
  const raw: RawItem[] = [];
  // Prefer the persisted row UUID as the base id — historical data may
  // contain rows with duplicate seq values (from a since-fixed concurrency
  // bug in persistAndBroadcast), and React keys must remain unique.
  for (const e of events) {
    const baseId = e.id ? `ev-${e.id}` : `ev-${e.seq}`;
    raw.push(...mapAgentEventRaw(e.event, baseId));
  }

  // Merge tool_results into preceding tool_uses with the same toolUseId.
  // Walk backwards once we hit a result so resumed sessions still pair up.
  const toolIndex = new Map<string, number>();
  const out: TranscriptItem[] = [];
  for (const item of raw) {
    if (item.kind === "_tool_use") {
      const callItem: TranscriptItem = {
        kind: "tool_call",
        id: item.id,
        toolUseId: item.toolUseId,
        name: item.name,
        input: item.input,
      };
      toolIndex.set(item.toolUseId, out.length);
      out.push(callItem);
      continue;
    }
    if (item.kind === "_tool_result") {
      const idx = toolIndex.get(item.toolUseId);
      const target = idx != null ? out[idx] : undefined;
      if (target && target.kind === "tool_call") {
        target.result = { content: item.content, isError: item.isError };
        toolIndex.delete(item.toolUseId);
        continue;
      }
      out.push({
        kind: "tool_result_orphan",
        id: item.id,
        toolUseId: item.toolUseId,
        content: item.content,
        isError: item.isError,
      });
      continue;
    }
    out.push(item);
  }
  return out;
}
