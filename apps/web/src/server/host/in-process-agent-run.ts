import "server-only";

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

import type {
  AgentEventStreamParams,
  AgentRunChunk,
} from "@vibe/host-protocol";

import { extractRunMeta } from "@/server/sessions/agent/extract-meta";
import { NdjsonStreamParser } from "@/server/sessions/agent/stream-parser";
import { tmuxHasSession } from "@/server/sessions/tmux";

import {
  deregisterRunInProcess,
  getRunEntryInProcess,
} from "./in-process-agent-runtime";
import {
  inProcessStreamSdkRun,
  isSdkRunActiveInProcess,
} from "./in-process-sdk";

const EXIT_POLL_MS = 500;

/**
 * In-process equivalent of the host's `agent-events` WS subscription.
 * Mirrors the host handler's tail+exit-poll behavior; emits
 * AgentRunChunk values directly through an async generator instead of
 * over a WebSocket.
 */
export async function* inProcessStreamAgentRun(
  params: AgentEventStreamParams,
  signal: AbortSignal,
): AsyncGenerator<AgentRunChunk, void, unknown> {
  const { sessionId, fromOffset } = params;

  // SDK runs have a different chunk source (an in-memory queue driven
  // by the query() loop, not a tail of an NDJSON file). Dispatch
  // before touching the CLI runtime's tail/poll plumbing.
  if (isSdkRunActiveInProcess(sessionId)) {
    yield* inProcessStreamSdkRun(sessionId, signal);
    return;
  }

  const entry = getRunEntryInProcess(sessionId);
  if (!entry) {
    throw new Error(`no active agent run for ${sessionId}`);
  }
  const { tmuxName, ndjsonPath, errPath, exitPath } = entry;

  const tail = spawn(
    "tail",
    ["-c", `+${fromOffset + 1}`, "-f", ndjsonPath],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  tail.stdout?.setEncoding("utf8");

  const parser = new NdjsonStreamParser(fromOffset);

  let claudeSessionId: string | undefined;
  let lastAssistantText: string | undefined;
  let resultText: string | undefined;

  const queue: AgentRunChunk[] = [];
  const waiters: Array<(c: AgentRunChunk | null) => void> = [];
  let closed = false;

  function push(chunk: AgentRunChunk): void {
    if (closed) return;
    const w = waiters.shift();
    if (w) w(chunk);
    else queue.push(chunk);
  }
  function close(): void {
    if (closed) return;
    closed = true;
    while (waiters.length) waiters.shift()!(null);
  }

  tail.stdout?.on("data", (data: string) => {
    for (const line of parser.feed(data)) {
      const meta = extractRunMeta(line.raw);
      if (meta.claudeSessionId) claudeSessionId = meta.claudeSessionId;
      if (meta.assistantText) lastAssistantText = meta.assistantText;
      if (meta.resultText) resultText = meta.resultText;
      push({ kind: "event", raw: line.raw, endOffset: line.endOffset });
    }
  });
  tail.on("error", () => close());

  let finalized = false;

  async function finalize(
    exitCode: number | null,
    reason: "sentinel" | "tmux_gone",
  ): Promise<void> {
    if (finalized) return;
    finalized = true;
    clearInterval(timer);
    // Allow tail one tick to flush remaining buffered output.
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
      // err file may already be gone
    }

    const live = getRunEntryInProcess(sessionId);
    const cancelled = live?.cancelled ?? false;
    const status = cancelled
      ? ("cancelled" as const)
      : exitCode === 0
        ? ("succeeded" as const)
        : ("failed" as const);

    push({
      kind: "run_status",
      status,
      exitCode,
      reason,
      claudeSessionId: claudeSessionId ?? null,
      lastAssistantText: lastAssistantText ?? null,
      resultText: resultText ?? null,
      stderr,
    });
    deregisterRunInProcess(sessionId);
    close();
  }

  let polling = false;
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
        const stillRunning = await tmuxHasSession(tmuxName);
        if (!stillRunning) {
          await finalize(null, "tmux_gone");
        }
      } finally {
        polling = false;
      }
    })();
  }, EXIT_POLL_MS);

  const onAbort = (): void => {
    clearInterval(timer);
    try {
      tail.kill("SIGTERM");
    } catch {
      // ignore
    }
    close();
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    while (true) {
      if (queue.length > 0) {
        yield queue.shift()!;
        continue;
      }
      if (closed) return;
      const next = await new Promise<AgentRunChunk | null>((resolve) => {
        waiters.push(resolve);
      });
      if (next === null) return;
      yield next;
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    clearInterval(timer);
    try {
      tail.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}
