import {
  query,
  type Query,
  type SDKControlGetContextUsageResponse,
  type SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type {
  AgentLaunchRequest,
  AgentRunChunk,
} from "@vibe/host-protocol";

import {
  appendAgentEvent,
  listEventsFromOffset,
  markRunFinished,
  setClaudeSessionId,
} from "../db";

import { extractSdkRunMeta, toStoredAgentEvent } from "./sdk-adapter";
import { RunSubscribers, type RunSubscriber } from "./subscriber";

/**
 * SDK-driven counterpart to {@link RunController}. Where the legacy
 * controller tails a file the CLI writes to, this one consumes the
 * `query()` AsyncIterable directly and persists each SDKMessage to
 * the host's `agent_events` table.
 *
 * Compared to the legacy controller:
 *  - No tmux. No NDJSON file. Cancel = AbortController.abort().
 *  - No `tail -c +N` resume — the SDK does session resume internally
 *    via `options.resume`. `ndjsonOffset` is repurposed as a synthetic
 *    monotonic counter so the unique (session_id, ndjs_offset)
 *    constraint still holds and the schema doesn't have to change.
 *  - Host crash = run dies. The legacy detached-tmux trick doesn't
 *    apply. Recovery is via SDK `resume` on the next start, captured
 *    in `setClaudeSessionId` exactly as today.
 *
 * Lifecycle:
 *  1. `start()` — kicks off the background `query()` iteration.
 *  2. Each SDKMessage → `appendAgentEvent` + broadcast to subscribers.
 *  3. Result message OR abort → `finalize()` → `markRunFinished` +
 *     final `run_status` chunk + `onFinished()` callback.
 */

export type SdkRunControllerInit = {
  spec: AgentLaunchRequest;
  /** Starting counter value for the synthetic offset. */
  fromOffset?: number;
  /** Called when the run finishes so the runtime can drop the controller. */
  onFinished: (sessionId: string) => void;
};

export class SdkRunController {
  readonly sessionId: string;
  readonly startedAt = Date.now();
  /**
   * Stable human-readable label, exposed in `listActiveAgentRuns` and
   * the launch response. Vestigial post-VIBE-178: the SDK runner has
   * no underlying process, so this string corresponds to nothing the
   * web can attach to. Kept on the wire for back-compat.
   */
  readonly processName: string;

  cancelled = false;

  private readonly spec: AgentLaunchRequest;
  private readonly subscribers = new RunSubscribers();
  private readonly abortController = new AbortController();
  private readonly onFinished: (sessionId: string) => void;

  private headOffset: number;
  private finished = false;
  private finalChunk: AgentRunChunk | null = null;
  private finalReason: string | null = null;

  private claudeSessionId: string | undefined;
  private lastAssistantText: string | undefined;
  private resultText: string | undefined;
  private resultError: string | undefined;

  /**
   * The live `Query` handle from the SDK. Held so callers (e.g. the
   * `/context` UI) can invoke `query.getContextUsage()` against the
   * running session. Null before `run()` starts and after `finalize()`.
   */
  private queryHandle: Query | null = null;

  constructor(init: SdkRunControllerInit) {
    this.spec = init.spec;
    this.sessionId = init.spec.sessionId;
    this.processName = `vibesdk-${init.spec.issueKey}-${init.spec.sessionId.slice(0, 8)}`;
    this.headOffset = init.fromOffset ?? 0;
    this.onFinished = init.onFinished;
  }

  start(): void {
    if (this.finished) return;
    void this.run();
  }

  cancel(): void {
    this.cancelled = true;
    this.abortController.abort();
  }

  subscribe(
    fromOffset: number,
    sub: RunSubscriber,
    signal: AbortSignal,
  ): void {
    const removeAbortListener = this.subscribers.add(sub, signal);

    const past = listEventsFromOffset(this.sessionId, fromOffset + 1);
    for (const row of past) {
      sub.emit({
        kind: "event",
        eventId: row.eventId,
        raw: row.payload,
        endOffset: row.ndjsonOffset,
      });
    }

    if (this.finished) {
      if (this.finalChunk) sub.emit(this.finalChunk);
      this.subscribers.remove(sub);
      removeAbortListener();
      sub.end(this.finalReason ?? "agent_exited");
    }
  }

  // ---- Internals ------------------------------------------------------

  private async run(): Promise<void> {
    try {
      const q = query({
        prompt: this.spec.prompt,
        options: this.buildOptions(),
      });
      this.queryHandle = q;

      for await (const msg of q as AsyncIterable<SDKMessage>) {
        if (this.cancelled) break;
        this.onMessage(msg);
      }
      await this.finalize(null);
    } catch (err) {
      if (this.cancelled) {
        await this.finalize(null);
      } else {
        this.resultError =
          err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        await this.finalize(this.resultError);
      }
    }
  }

  /**
   * Live context-window breakdown from the SDK — same data the
   * `/context` slash command shows in interactive Claude Code. Returns
   * null when the session has no live handle (run already finalized,
   * or `run()` hasn't started yet). Swallows SDK errors as null so a
   * mid-cleanup race doesn't blow up the route.
   */
  async getContextUsage(): Promise<SDKControlGetContextUsageResponse | null> {
    if (!this.queryHandle || this.finished) return null;
    try {
      return await this.queryHandle.getContextUsage();
    } catch (err) {
      console.error(
        `[sdk-runner ${this.sessionId}] getContextUsage failed:`,
        err,
      );
      return null;
    }
  }

  private buildOptions(): Parameters<typeof query>[0]["options"] {
    const sysAppend = this.spec.systemPrompt?.trim();
    return {
      cwd: this.spec.cwd,
      model: this.spec.model,
      permissionMode: PERMISSION_MODE[this.spec.mode],
      tools: { type: "preset", preset: "claude_code" },
      systemPrompt: sysAppend
        ? { type: "preset", preset: "claude_code", append: sysAppend }
        : { type: "preset", preset: "claude_code" },
      disallowedTools: ["AskUserQuestion"],
      // Isolate per-host config from the user's ~/.claude so behavior
      // is reproducible across machines. Worktree-local config (e.g. a
      // checked-in CLAUDE.md) still loads.
      settingSources: ["project"],
      resume: this.spec.resumeClaudeSessionId ?? undefined,
      mcpServers: extractMcpServers(this.spec.mcpConfig),
      abortController: this.abortController,
      env: this.buildEnv(),
    };
  }

  /**
   * Build the env block the SDK process should see. Layers, low to
   * high precedence:
   *   1. `process.env` (host inherits this from `claude login` etc.)
   *   2. `CLAUDE_CONFIG_DIR` from the per-agent config dir
   *   3. `credentialEnv` overrides — `null` values delete the key.
   *
   * Returning `undefined` (no overrides at all) lets the SDK default to
   * `process.env`, which is the legacy path's behavior.
   */
  private buildEnv(): Record<string, string | undefined> | undefined {
    const overrides = this.spec.credentialEnv ?? null;
    const configDir = this.spec.claudeConfigDir;
    if (!overrides && !configDir) return undefined;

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

  private onMessage(msg: SDKMessage): void {
    const stored = toStoredAgentEvent(msg);
    if (stored == null) return;

    this.headOffset += 1;
    const offset = this.headOffset;

    let appended;
    try {
      appended = appendAgentEvent({
        sessionId: this.sessionId,
        payload: stored,
        ndjsonOffset: offset,
      });
    } catch (err) {
      console.error(
        `[sdk-runner ${this.sessionId}] failed to persist event at offset ${offset}:`,
        err,
      );
      return;
    }

    const meta = extractSdkRunMeta(msg);
    if (
      meta.claudeSessionId &&
      meta.claudeSessionId !== this.claudeSessionId
    ) {
      this.claudeSessionId = meta.claudeSessionId;
      try {
        setClaudeSessionId(this.sessionId, meta.claudeSessionId);
      } catch (err) {
        console.error(
          `[sdk-runner ${this.sessionId}] failed to persist claudeSessionId:`,
          err,
        );
      }
    }
    if (meta.assistantText) this.lastAssistantText = meta.assistantText;
    if (meta.resultText) this.resultText = meta.resultText;

    const chunk: AgentRunChunk = {
      kind: "event",
      eventId: appended.eventId,
      raw: stored,
      endOffset: offset,
    };
    this.subscribers.broadcast(chunk);
  }

  private async finalize(errorMessage: string | null): Promise<void> {
    if (this.finished) return;
    this.finished = true;
    this.queryHandle = null;

    const status = this.cancelled
      ? ("cancelled" as const)
      : errorMessage
        ? ("failed" as const)
        : ("succeeded" as const);
    const exitCode = errorMessage ? 1 : 0;

    try {
      markRunFinished(this.sessionId, status, exitCode);
    } catch (err) {
      console.error(
        `[sdk-runner ${this.sessionId}] failed to mark run finished:`,
        err,
      );
    }

    const finalChunk: AgentRunChunk = {
      kind: "run_status",
      status,
      exitCode,
      reason: "sentinel",
      claudeSessionId: this.claudeSessionId ?? null,
      lastAssistantText: this.lastAssistantText ?? null,
      resultText: this.resultText ?? null,
      stderr: errorMessage ?? "",
    };
    this.finalChunk = finalChunk;
    this.finalReason = "agent_exited";

    this.subscribers.endAll(finalChunk, "agent_exited");
    this.onFinished(this.sessionId);
  }
}

// Match the CLI runner's mode mapping. Headless query() has no UI for
// approval prompts so non-plan modes route to bypassPermissions.
const PERMISSION_MODE: Record<AgentLaunchRequest["mode"], "plan" | "bypassPermissions"> = {
  plan: "plan",
  "auto-edit": "bypassPermissions",
  ask: "bypassPermissions",
};

/**
 * Read a CLI-style `.mcp.json` payload (the shape today's launcher
 * writes to disk: `{ mcpServers: { name: { type: "http", url, headers
 * } } }`) and return the SDK's `options.mcpServers` map. Returns
 * undefined if no servers are configured — the SDK accepts that.
 */
function extractMcpServers(
  raw: unknown,
): Parameters<typeof query>[0]["options"] extends infer O
  ? O extends { mcpServers?: infer M }
    ? M | undefined
    : undefined
  : undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const servers = (raw as { mcpServers?: unknown }).mcpServers;
  if (!servers || typeof servers !== "object") return undefined;
  return servers as never;
}
