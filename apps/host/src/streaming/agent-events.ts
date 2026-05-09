import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

import {
  AgentEventStreamParamsSchema,
  type AgentRunChunk,
} from "@vibe/host-protocol";

import { extractRunMeta } from "../agent/extract-meta";
import {
  deregisterRun,
  getRunEntry,
} from "../agent/runtime";
import { NdjsonStreamParser } from "../agent/stream-parser";
import { tmuxHasSession } from "../tmux";

import type { StreamHandler } from "./registry";

const EXIT_POLL_MS = 500;

/**
 * High-level agent run event stream. Subscribers identify the run by
 * sessionId; the host runtime resolves paths + tmux name from its
 * registry. Same tail+poll mechanics as agent-output but emits
 * AgentRunChunk (event + run_status with metadata) instead of raw
 * NDJSON chunks + a separate exit chunk.
 *
 * Multiple concurrent subscribers for the same session each get their
 * own tail process — fine for Phase B with at most one web subscriber
 * per run. Phase C will collapse this onto a single shared tail backed
 * by SQLite-driven replay.
 */
export const agentEventsStream: StreamHandler = async (rawParams, emitter) => {
  const parsed = AgentEventStreamParamsSchema.safeParse(rawParams);
  if (!parsed.success) {
    emitter.error(
      "bad_params",
      parsed.error.issues[0]?.message ?? "Invalid agent-events params",
    );
    return;
  }
  const { sessionId, fromOffset } = parsed.data;

  const entry = getRunEntry(sessionId);
  if (!entry) {
    emitter.error("no_active_run", `no active agent run for ${sessionId}`);
    return;
  }
  const { tmuxName, ndjsonPath, errPath, exitPath } = entry;

  const tail = spawn(
    "tail",
    ["-c", `+${fromOffset + 1}`, "-f", ndjsonPath],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const parser = new NdjsonStreamParser(fromOffset);

  let claudeSessionId: string | undefined;
  let lastAssistantText: string | undefined;
  let resultText: string | undefined;

  function emitChunk(chunk: AgentRunChunk): void {
    emitter.emit(chunk);
  }

  tail.stdout?.setEncoding("utf8");
  tail.stdout?.on("data", (chunk: string) => {
    for (const line of parser.feed(chunk)) {
      const meta = extractRunMeta(line.raw);
      if (meta.claudeSessionId) claudeSessionId = meta.claudeSessionId;
      if (meta.assistantText) lastAssistantText = meta.assistantText;
      if (meta.resultText) resultText = meta.resultText;
      emitChunk({
        kind: "event",
        raw: line.raw,
        endOffset: line.endOffset,
      });
    }
  });

  let finalized = false;
  let polling = false;

  async function finalize(
    exitCode: number | null,
    reason: "sentinel" | "tmux_gone",
  ): Promise<void> {
    if (finalized) return;
    finalized = true;
    clearInterval(timer);
    // Allow tail one tick to flush remaining buffered output before we
    // kill it; otherwise the final assistant message can be lost.
    await new Promise((r) => setTimeout(r, 200));
    try {
      tail.kill("SIGTERM");
    } catch {
      // already exited
    }

    let stderr = "";
    try {
      stderr = await readFile(errPath, "utf8");
    } catch {
      // err file may already be gone or never created
    }

    // Re-read the registry entry so a cancellation that arrived after
    // the initial getRunEntry() call is reflected in the status. The
    // host runtime sets `cancelled` synchronously before tmuxKillSession,
    // and tmux usually goes away on the next exit-poll tick.
    const live = getRunEntry(sessionId);
    const cancelled = live?.cancelled ?? false;
    const status = cancelled
      ? ("cancelled" as const)
      : exitCode === 0
        ? ("succeeded" as const)
        : ("failed" as const);

    emitChunk({
      kind: "run_status",
      status,
      exitCode,
      reason,
      claudeSessionId: claudeSessionId ?? null,
      lastAssistantText: lastAssistantText ?? null,
      resultText: resultText ?? null,
      stderr,
    });
    deregisterRun(sessionId);
    emitter.end("agent_exited");
  }

  const timer = setInterval(() => {
    if (polling) return;
    polling = true;
    void (async () => {
      try {
        if (existsSync(exitPath)) {
          let code: number | null = null;
          try {
            const raw = readFileSync(exitPath, "utf8").trim();
            const parsedCode = Number.parseInt(raw, 10);
            code = Number.isFinite(parsedCode) ? parsedCode : null;
          } catch {
            code = null;
          }
          await finalize(code, "sentinel");
          return;
        }
        // Fallback: tmux died without writing the exit sentinel —
        // typical for cancel (kill-session SIGKILL) or a tmux crash.
        const stillRunning = await tmuxHasSession(tmuxName);
        if (!stillRunning) {
          await finalize(null, "tmux_gone");
        }
      } finally {
        polling = false;
      }
    })();
  }, EXIT_POLL_MS);

  emitter.signal.addEventListener("abort", () => {
    clearInterval(timer);
    try {
      tail.kill("SIGTERM");
    } catch {
      // ignore
    }
  });

  tail.on("error", (err) => {
    if (finalized) return;
    emitter.error("tail_failed", err.message);
  });
};
