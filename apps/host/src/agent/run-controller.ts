import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

import type { AgentRunChunk } from "@vibe/host-protocol";

import {
  appendAgentEvent,
  listEventsFromOffset,
  markRunFinished,
  setClaudeSessionId,
} from "../db";
import {
  AGENT_RUN_FINALIZE_FLUSH_MS,
  AGENT_RUN_POLL_INTERVAL_MS,
} from "../lib/timings";
import { tmuxHasSession, tmuxKillSession } from "../tmux";

import { extractRunMeta } from "./extract-meta";
import { NdjsonStreamParser } from "./stream-parser";

const EXIT_POLL_MS = AGENT_RUN_POLL_INTERVAL_MS;

export type RunControllerInit = {
  sessionId: string;
  tmuxName: string;
  ndjsonPath: string;
  errPath: string;
  exitPath: string;
  scriptPath: string;
  promptPath: string;
  mcpConfigPath: string;
  systemPromptPath: string;
  /** Bytes of NDJSON already consumed and persisted in agent_events. */
  fromOffset: number;
  /** Called when the run finishes so the runtime can drop the controller. */
  onFinished: (sessionId: string) => void;
};

export type RunSubscriber = {
  emit: (chunk: AgentRunChunk) => void;
  end: (reason?: string) => void;
};

/**
 * Owns one running agent run end-to-end on the host side. Spawns a
 * single `tail -f` against the launcher's NDJSON file regardless of
 * how many WS subscribers are attached, persists each parsed line into
 * the host SQLite (agent_events + event_outbox + run_state.ndjson_offset
 * in one transaction), and broadcasts an `AgentRunChunk` to every
 * active subscriber.
 *
 * The tail keeps running even when nobody is subscribed — that's the
 * core of the local-first design: the host preserves the event stream
 * for web to pick up later. On exit (sentinel or tmux gone) the
 * controller stamps run_state.finished_at, emits a final run_status
 * chunk, ends each subscriber, and asks the runtime to deregister.
 */
export class RunController {
  readonly sessionId: string;
  readonly tmuxName: string;
  readonly ndjsonPath: string;
  readonly errPath: string;
  readonly exitPath: string;
  readonly scriptPath: string;
  readonly promptPath: string;
  readonly mcpConfigPath: string;
  readonly systemPromptPath: string;
  readonly startedAt = Date.now();

  /** Set by `cancel()`; consumed by the exit handler. */
  cancelled = false;

  /** Bytes consumed + persisted so far. Advances on every successful append. */
  private headOffset: number;

  private finished = false;
  private finalChunk: AgentRunChunk | null = null;
  private finalReason: string | null = null;

  private claudeSessionId: string | undefined;
  private lastAssistantText: string | undefined;
  private resultText: string | undefined;

  private readonly subscribers = new Set<RunSubscriber>();

  private tail: ChildProcess | null = null;
  private timer: NodeJS.Timeout | null = null;
  private polling = false;

  private readonly onFinished: (sessionId: string) => void;

  constructor(init: RunControllerInit) {
    this.sessionId = init.sessionId;
    this.tmuxName = init.tmuxName;
    this.ndjsonPath = init.ndjsonPath;
    this.errPath = init.errPath;
    this.exitPath = init.exitPath;
    this.scriptPath = init.scriptPath;
    this.promptPath = init.promptPath;
    this.mcpConfigPath = init.mcpConfigPath;
    this.systemPromptPath = init.systemPromptPath;
    this.headOffset = init.fromOffset;
    this.onFinished = init.onFinished;
  }

  /** Idempotent: subsequent calls are no-ops. */
  start(): void {
    if (this.tail || this.finished) return;

    const parser = new NdjsonStreamParser(this.headOffset);
    const tail = spawn(
      "tail",
      ["-c", `+${this.headOffset + 1}`, "-f", this.ndjsonPath],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    tail.stdout?.setEncoding("utf8");
    tail.stdout?.on("data", (data: string) => {
      for (const line of parser.feed(data)) {
        this.onLine(line.raw, line.endOffset);
      }
    });
    tail.on("error", (err) => {
      // Tail can fail if the file is removed mid-run; let the exit-poll
      // pick up the run termination and finalise.
      console.error(
        `[run-controller ${this.sessionId}] tail error:`,
        err.message,
      );
    });
    this.tail = tail;

    this.timer = setInterval(() => this.pollExit(), EXIT_POLL_MS);
  }

  cancel(): void {
    this.cancelled = true;
    void tmuxKillSession(this.tmuxName).catch(() => {
      // tmux already gone — exit-poll will notice on the next tick
    });
  }

  /**
   * Hand a subscriber every event from `fromOffset` onward, then stay
   * attached for live updates until end / abort. If the run has
   * already finished, replays all stored events plus the final
   * run_status chunk and ends synchronously.
   *
   * Phase C only supports a single concurrent subscriber per run — the
   * web runner subscribes once on start() and once on reconcile, never
   * both. Multi-subscriber would require either a per-subscriber
   * lastEmittedOffset filter or a fan-out queue; we'll address it when
   * the use-case actually appears.
   */
  subscribe(
    fromOffset: number,
    sub: RunSubscriber,
    signal: AbortSignal,
  ): void {
    this.subscribers.add(sub);

    const onAbort = (): void => {
      this.subscribers.delete(sub);
    };
    signal.addEventListener("abort", onAbort, { once: true });

    // Catch up from SQLite for everything between fromOffset and the
    // current head. Using >= since `ndjsonOffset` is the END-of-line
    // offset, so an event written at offset N has fromOffset N-1
    // already covered if the caller already saw it.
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
      this.subscribers.delete(sub);
      signal.removeEventListener("abort", onAbort);
      sub.end(this.finalReason ?? "agent_exited");
    }
  }

  // ---- Internals ------------------------------------------------------

  private onLine(raw: unknown, endOffset: number): void {
    // Skip lines we've already persisted (defensive — fromOffset should
    // have started us past them, but `tail -c +N` can occasionally
    // overlap on file rotation).
    if (endOffset <= this.headOffset) return;

    let appended;
    try {
      appended = appendAgentEvent({
        sessionId: this.sessionId,
        payload: raw,
        ndjsonOffset: endOffset,
      });
    } catch (err) {
      // A failed write means we don't broadcast — the event is lost
      // until the file is re-tailed. Surface it so the operator notices.
      console.error(
        `[run-controller ${this.sessionId}] failed to persist event at offset ${endOffset}:`,
        err,
      );
      return;
    }
    this.headOffset = endOffset;

    const meta = extractRunMeta(raw);
    if (
      meta.claudeSessionId &&
      meta.claudeSessionId !== this.claudeSessionId
    ) {
      this.claudeSessionId = meta.claudeSessionId;
      try {
        setClaudeSessionId(this.sessionId, meta.claudeSessionId);
      } catch (err) {
        console.error(
          `[run-controller ${this.sessionId}] failed to persist claudeSessionId:`,
          err,
        );
      }
    }
    if (meta.assistantText) this.lastAssistantText = meta.assistantText;
    if (meta.resultText) this.resultText = meta.resultText;

    const chunk: AgentRunChunk = {
      kind: "event",
      eventId: appended.eventId,
      raw,
      endOffset,
    };
    for (const s of this.subscribers) {
      try {
        s.emit(chunk);
      } catch {
        // ignore one bad subscriber; others continue
      }
    }
  }

  private pollExit(): void {
    if (this.polling || this.finished) return;
    this.polling = true;
    void (async () => {
      try {
        if (existsSync(this.exitPath)) {
          let code: number | null = null;
          try {
            const raw = readFileSync(this.exitPath, "utf8").trim();
            const parsedCode = Number.parseInt(raw, 10);
            code = Number.isFinite(parsedCode) ? parsedCode : null;
          } catch {
            code = null;
          }
          await this.finalize(code, "sentinel");
          return;
        }
        const stillRunning = await tmuxHasSession(this.tmuxName);
        if (!stillRunning) {
          await this.finalize(null, "tmux_gone");
        }
      } finally {
        this.polling = false;
      }
    })();
  }

  private async finalize(
    exitCode: number | null,
    reason: "sentinel" | "tmux_gone",
  ): Promise<void> {
    if (this.finished) return;
    this.finished = true;

    if (this.timer) clearInterval(this.timer);
    this.timer = null;

    // Flush window for trailing tail output before we tear it down,
    // otherwise the final assistant message can be lost.
    await new Promise((r) => setTimeout(r, AGENT_RUN_FINALIZE_FLUSH_MS));
    if (this.tail) {
      try {
        this.tail.kill("SIGTERM");
      } catch {
        // already exited
      }
      this.tail = null;
    }

    let stderr = "";
    try {
      stderr = await readFile(this.errPath, "utf8");
    } catch {
      // err file may already be gone
    }

    const status = this.cancelled
      ? ("cancelled" as const)
      : exitCode === 0
        ? ("succeeded" as const)
        : ("failed" as const);

    try {
      markRunFinished(this.sessionId, status, exitCode);
    } catch (err) {
      console.error(
        `[run-controller ${this.sessionId}] failed to mark run finished:`,
        err,
      );
    }

    const finalChunk: AgentRunChunk = {
      kind: "run_status",
      status,
      exitCode,
      reason,
      claudeSessionId: this.claudeSessionId ?? null,
      lastAssistantText: this.lastAssistantText ?? null,
      resultText: this.resultText ?? null,
      stderr,
    };
    this.finalChunk = finalChunk;
    this.finalReason = "agent_exited";

    for (const sub of [...this.subscribers]) {
      try {
        sub.emit(finalChunk);
      } catch {
        // ignore
      }
      try {
        sub.end("agent_exited");
      } catch {
        // ignore
      }
    }
    this.subscribers.clear();

    this.onFinished(this.sessionId);
  }
}
