import "server-only";

import { spawn, type ChildProcess } from "node:child_process";

import { ApiError } from "@/lib/api";
import type { NewSession } from "@/lib/db/schema/sessions";
import type {
  AgentEventDTO,
  AgentMode,
  AgentModel,
  SendAgentMessageInput,
} from "@/lib/validations/session-schema";
import { createAgentIssueComment } from "@/server/comments";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import { findAgentWithProviderById } from "@/server/agents/agent.repository";

import {
  insertAgentEvent,
  listAgentEvents,
  nextAgentSeq,
} from "./agent.repository";
import { toSessionDTO } from "./session.dto";
import { publishSessionEvent } from "./session.events";
import { findSessionById, updateSession } from "./session.repository";
import { tmuxSendKeysLiteral } from "./tmux";

// Wrapper that updates the session row and pushes a `session.updated`
// event to any issue-scoped subscribers, so the sessions list can show
// run-status badges in realtime.
async function updateSessionAndPublish(
  sessionId: string,
  patch: Partial<NewSession>,
): Promise<void> {
  const updated = await updateSession(sessionId, patch);
  if (!updated) return;
  publishSessionEvent(updated.issueId, {
    type: "session.updated",
    session: toSessionDTO(updated),
  });
}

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
// Per-session write queue. nextAgentSeq() is MAX(seq)+1, so concurrent
// persists during a fast NDJSON burst can read the same MAX and collide
// on seq — which then breaks React keys downstream. Chain writes so seq
// allocation and insert happen one at a time per session.
const writeQueues = new Map<string, Promise<void>>();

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
  const prev = writeQueues.get(sessionId) ?? Promise.resolve();
  const next = prev.then(async () => {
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
  });
  // Swallow errors on the chained promise so one failure doesn't poison
  // every subsequent write — but still surface the error to the caller.
  const tracked = next.catch(() => {});
  writeQueues.set(sessionId, tracked);
  void tracked.finally(() => {
    if (writeQueues.get(sessionId) === tracked) {
      writeQueues.delete(sessionId);
    }
  });
  return next;
}

export function isAgentRunning(sessionId: string): boolean {
  return runs.has(sessionId);
}

export async function cancelAgentRun(sessionId: string): Promise<void> {
  const handle = runs.get(sessionId);
  if (!handle) return;
  handle.cancelled = true;
  const pid = handle.proc.pid;
  if (typeof pid !== "number" || pid <= 0) return;

  // Negative pid targets the whole process group, so any subprocess claude
  // spawned (tool-call shells, MCP servers, etc.) gets the signal too. With
  // just `proc.kill()` those children would survive and keep the run alive.
  const killGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal);
    } catch {
      // process or group already gone
    }
  };

  killGroup("SIGTERM");

  // claude CLI may ignore or be slow to handle SIGTERM (e.g. mid tool call).
  // Wait briefly for a clean exit, then SIGKILL the group so the Stop button
  // is guaranteed to actually stop the run.
  await new Promise<void>((resolve) => {
    if (handle.proc.exitCode !== null || handle.proc.signalCode !== null) {
      resolve();
      return;
    }
    const onExit = () => {
      clearTimeout(timer);
      resolve();
    };
    handle.proc.once("exit", onExit);
    const timer = setTimeout(() => {
      handle.proc.off("exit", onExit);
      killGroup("SIGKILL");
      resolve();
    }, 3000);
  });
}

// Drop the user into `claude --resume <id>` inside the session's tmux pane.
// Mirrors the env that `sendAgentMessage` uses for the headless run, so a
// custom-provider agent keeps its CLAUDE_CONFIG_DIR when the user takes the
// session interactive — without it the resumed CLI would fall back to the
// default config and lose the provider's auth.
export async function resumeAgentInTerminal(sessionId: string): Promise<void> {
  const row = await findSessionById(sessionId);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.tmuxSessionName) {
    throw ApiError.unprocessable("Session is not running");
  }
  if (!row.agentClaudeSessionId) {
    throw ApiError.unprocessable("Session has no headless run to resume");
  }

  const agent = row.agentId
    ? await findAgentWithProviderById(row.agentId)
    : null;
  const configDir = agent?.provider?.claudeConfigDir ?? null;

  const prefix = configDir
    ? `CLAUDE_CONFIG_DIR=${shellQuote(configDir)} `
    : "";
  const cmd = `${prefix}${CLAUDE_BIN} --resume ${row.agentClaudeSessionId}\r`;
  await tmuxSendKeysLiteral(row.tmuxSessionName, cmd);
}

// POSIX single-quote escape: wrap in single quotes and replace any embedded
// single quote with the standard '\'' sequence. Safe for arbitrary paths.
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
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

  const issue = await findIssueById(row.issueId);
  if (!issue) { throw ApiError.notFound("Issue not found"); }

  const agent = row.agentId
    ? await findAgentWithProviderById(row.agentId)
    : null;

  const model = (input.model ?? row.agentModel ?? "claude-sonnet-4-6") as AgentModel;
  const mode = (input.mode ?? row.agentMode ?? "ask") as AgentMode;

  await updateSessionAndPublish(sessionId, {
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
    const env = {
      ...process.env,
      ...(agent?.provider?.claudeConfigDir
        ? { CLAUDE_CONFIG_DIR: agent.provider.claudeConfigDir }
        : {}),
    };
    proc = spawn(CLAUDE_BIN, args, {
      cwd: row.worktreePath,
      stdio: ["ignore", "pipe", "pipe"],
      env,
      // Make claude a process-group leader so cancelAgentRun can signal the
      // whole group (claude + any tool-call subprocesses) at once.
      detached: true,
    });
  } catch (err) {
    await updateSessionAndPublish(sessionId, { agentRunStatus: "failed" });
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
  let resultText: string | undefined;
  let lastAssistantText: string | undefined;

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
      if (parsed && typeof parsed === "object") {
        const obj = parsed as { type?: string };
        if (
          obj.type === "system" &&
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
        } else if (obj.type === "assistant") {
          const text = extractAssistantText(parsed);
          if (text) lastAssistantText = text;
        } else if (obj.type === "result") {
          const r = (parsed as { result?: unknown }).result;
          if (typeof r === "string" && r.trim()) resultText = r;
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
    const status = handle.cancelled
      ? "cancelled"
      : code === 0
        ? "succeeded"
        : "failed";
    // Broadcast the synthetic run_status terminal event first, so the
    // Stop-button UI re-enables the input the instant the proc exits.
    // The slow work below (issue-comment write) used to gate this, which
    // left the UI stuck in "running" for seconds after a cancel.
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
    void (async () => {
      try {
        await updateSessionAndPublish(sessionId, {
          agentRunStatus: status,
          ...(claudeSessionId
            ? { agentClaudeSessionId: claudeSessionId }
            : {}),
        });
      } catch (err) {
        console.error("Failed to update session run status", err);
      }
      if (status !== "succeeded" && stderrBuf.trim()) {
        try {
          await persistAndBroadcast(sessionId, {
            type: "error",
            message: stderrBuf.trim().slice(0, 4096),
          });
        } catch (err) {
          console.error("Failed to persist agent stderr", err);
        }
      }
      const commentBody = formatAgentFinishComment({
        status,
        exitCode: code,
        stderrBuf,
        resultText,
        lastAssistantText,
      });
      if (commentBody) {
        try {
          await createAgentIssueComment(
            row.issueId,
            row.agentId,
            sessionId,
            commentBody,
          );
          // A successful run that produced a comment is the "ready for
          // review" signal — bump in_progress issues to in_review. We
          // re-read the issue here so a concurrent user edit (e.g.
          // someone manually moved it to "done") wins over the bump.
          if (status === "succeeded") {
            const issue = await findIssueById(row.issueId);
            if (issue && issue.status === "in_progress") {
              await updateIssueRow(row.issueId, { status: "in_review" });
            }
          }
        } catch (err) {
          // Don't fail the run if commenting fails.
          console.error("Failed to post agent-finish comment", err);
        }
      }
    })();
  });
}

function extractAssistantText(parsed: unknown): string | undefined {
  const message = (parsed as { message?: unknown }).message;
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

function formatAgentFinishComment(args: {
  status: "succeeded" | "failed" | "cancelled";
  exitCode: number | null;
  stderrBuf: string;
  resultText: string | undefined;
  lastAssistantText: string | undefined;
}): string | null {
  const { status, exitCode, stderrBuf, resultText, lastAssistantText } = args;
  const body = (resultText ?? lastAssistantText ?? "").trim();
  if (status === "cancelled") {
    return body ? `Agent run cancelled.\n\n${body}` : "Agent run cancelled.";
  }
  if (status === "failed") {
    const tail = stderrBuf.trim().slice(-500);
    const errBlock = tail ? `\n\n\`\`\`\n${tail}\n\`\`\`` : "";
    const header = `Agent run failed${exitCode != null ? ` (exit code ${exitCode})` : ""}.`;
    return body ? `${header}\n\n${body}${errBlock}` : `${header}${errBlock}`;
  }
  // succeeded — only post if the agent actually produced something.
  return body || null;
}
