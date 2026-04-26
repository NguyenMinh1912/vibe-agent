import "server-only";

import { spawn, type ChildProcess } from "node:child_process";

import { ApiError } from "@/lib/api";
import type {
  AgentEventDTO,
  AgentMode,
  AgentModel,
  SendAgentMessageInput,
} from "@/lib/validations/session-schema";

import {
  insertAgentEvent,
  listAgentEvents,
  nextAgentSeq,
} from "./agent.repository";
import { findSessionById, updateSession } from "./session.repository";

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";

// Headless `claude -p` has no UI to surface approval prompts, so any
// mode that prompts (default, or acceptEdits for non-edit tools like
// Bash) silently blocks tool calls. Map both interactive modes to
// bypassPermissions so tools execute; only `plan` keeps its read-only
// guard.
const PERMISSION_MODE: Record<AgentMode, string> = {
  plan: "plan",
  "auto-edit": "bypassPermissions",
  ask: "bypassPermissions",
};

type Listener = (e: AgentEventDTO) => void;

type RunHandle = {
  proc: ChildProcess;
  cancelled: boolean;
};

const listeners = new Map<string, Set<Listener>>();
const runs = new Map<string, RunHandle>();

function broadcast(sessionId: string, event: AgentEventDTO): void {
  const set = listeners.get(sessionId);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // swallow listener errors so one bad consumer doesn't break others
    }
  }
}

export function subscribeAgent(
  sessionId: string,
  listener: Listener,
): () => void {
  let set = listeners.get(sessionId);
  if (!set) {
    set = new Set();
    listeners.set(sessionId, set);
  }
  set.add(listener);
  return () => {
    const s = listeners.get(sessionId);
    if (!s) return;
    s.delete(listener);
    if (s.size === 0) listeners.delete(sessionId);
  };
}

export async function getAgentHistory(
  sessionId: string,
): Promise<AgentEventDTO[]> {
  const rows = await listAgentEvents(sessionId);
  return rows.map((r) => ({
    id: r.id,
    seq: r.seq,
    event: r.event,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function persistAndBroadcast(
  sessionId: string,
  rawEvent: unknown,
): Promise<void> {
  const seq = await nextAgentSeq(sessionId);
  const row = await insertAgentEvent({
    sessionId,
    seq,
    event: rawEvent as object,
  });
  broadcast(sessionId, {
    id: row.id,
    seq: row.seq,
    event: row.event,
    createdAt: row.createdAt.toISOString(),
  });
}

export function isAgentRunning(sessionId: string): boolean {
  return runs.has(sessionId);
}

export async function cancelAgentRun(sessionId: string): Promise<void> {
  const handle = runs.get(sessionId);
  if (!handle) return;
  handle.cancelled = true;
  try {
    handle.proc.kill("SIGTERM");
  } catch {
    // already exited
  }
}

export async function sendAgentMessage(
  sessionId: string,
  input: SendAgentMessageInput,
): Promise<void> {
  const row = await findSessionById(sessionId);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.worktreePath) {
    throw ApiError.unprocessable("Session has no worktree");
  }
  if (runs.has(sessionId)) {
    throw ApiError.conflict("Agent is already running for this session");
  }

  const model = (input.model ?? row.agentModel ?? "claude-sonnet-4-6") as AgentModel;
  const mode = (input.mode ?? row.agentMode ?? "ask") as AgentMode;

  await updateSession(sessionId, {
    agentModel: model,
    agentMode: mode,
    agentRunStatus: "running",
  });

  // Persist the user message first so the transcript shows it immediately,
  // even if the CLI fails to start.
  await persistAndBroadcast(sessionId, {
    type: "user",
    message: {
      role: "user",
      content: [{ type: "text", text: input.prompt }],
    },
  });

  const args = [
    "-p",
    input.prompt,
    "--output-format",
    "stream-json",
    "--verbose",
    "--model",
    model,
    "--permission-mode",
    PERMISSION_MODE[mode],
  ];
  if (row.agentClaudeSessionId) {
    args.push("--resume", row.agentClaudeSessionId);
  }

  let proc: ChildProcess;
  try {
    proc = spawn(CLAUDE_BIN, args, {
      cwd: row.worktreePath,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
  } catch (err) {
    await updateSession(sessionId, { agentRunStatus: "failed" });
    await persistAndBroadcast(sessionId, {
      type: "error",
      message: err instanceof Error ? err.message : "Failed to spawn agent",
    });
    throw ApiError.unprocessable("Failed to spawn claude CLI");
  }

  const handle: RunHandle = { proc, cancelled: false };
  runs.set(sessionId, handle);

  let stdoutBuf = "";
  let stderrBuf = "";
  let claudeSessionId: string | undefined;

  proc.stdout?.setEncoding("utf8");
  proc.stdout?.on("data", (chunk: string) => {
    stdoutBuf += chunk;
    let nl: number;
    while ((nl = stdoutBuf.indexOf("\n")) !== -1) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        // not valid JSON — wrap as raw output so it still surfaces in UI
        parsed = { type: "raw", text: line };
      }
      if (
        parsed &&
        typeof parsed === "object" &&
        (parsed as { type?: string }).type === "system" &&
        typeof (parsed as { session_id?: string }).session_id === "string"
      ) {
        const newId = (parsed as { session_id: string }).session_id;
        if (newId !== claudeSessionId) {
          claudeSessionId = newId;
          // Persist as soon as we know the id so reconnecting clients
          // (and the resume-in-terminal button) can use it before the
          // run completes.
          void updateSession(sessionId, { agentClaudeSessionId: newId });
        }
      }
      void persistAndBroadcast(sessionId, parsed);
    }
  });

  proc.stderr?.setEncoding("utf8");
  proc.stderr?.on("data", (chunk: string) => {
    stderrBuf += chunk;
  });

  proc.on("error", (err) => {
    void persistAndBroadcast(sessionId, {
      type: "error",
      message: err.message,
    });
  });

  proc.on("close", (code) => {
    runs.delete(sessionId);
    void (async () => {
      const status = handle.cancelled
        ? "cancelled"
        : code === 0
          ? "succeeded"
          : "failed";
      await updateSession(sessionId, {
        agentRunStatus: status,
        ...(claudeSessionId
          ? { agentClaudeSessionId: claudeSessionId }
          : {}),
      });
      if (status !== "succeeded" && stderrBuf.trim()) {
        await persistAndBroadcast(sessionId, {
          type: "error",
          message: stderrBuf.trim().slice(0, 4096),
        });
      }
      // Emit a synthetic terminal event so SSE listeners can update UI state.
      broadcast(sessionId, {
        id: `run-end-${Date.now()}`,
        seq: -1,
        event: {
          type: "run_status",
          status,
          exitCode: code,
        },
        createdAt: new Date().toISOString(),
      });
    })();
  });
}
