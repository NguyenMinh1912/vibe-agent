import "server-only";

import { open, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { createLogger } from "@/server/log";
import type { AgentRunStatus } from "@/lib/validations/session-schema";
import { createAgentIssueComment } from "@/server/comments";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import { refreshIssueAgentSnapshot } from "@/server/issues/issue.service";

import { persistAndBroadcast } from "./agent";
import { autoCommitIssueChanges } from "./agent/auto-commit";
import { extractAssistantText } from "./agent/finish-comment";
import { updateSessionAndPublish } from "./agent/session-state";

const log = createLogger("cli-transcript");

// How often to poll the transcript file for newly-appended lines. The
// interactive `claude` CLI flushes its JSONL transcript as it works; a
// short poll keeps the issue-list status / timeline close to live without
// the cross-platform flakiness of fs.watch (notably under WSL).
const POLL_MS = 400;

/**
 * Tails the interactive `claude` CLI's session transcript for a cli-runtime
 * session and reconstructs the same agent-event stream the SDK runtime
 * produces: each assistant/user line is persisted via the normal event
 * store (which also extracts `currentTask` from TodoWrite), and the
 * session's `agentRunStatus` is driven from the assistant `stop_reason`
 * (running mid-turn, idle once a turn ends).
 *
 * In-process only: the transcript lives on whichever machine runs the PTY,
 * so this watcher is meaningful when the web process owns the session.
 * Paired-host reconstruction (host tailer → outbox) is a follow-up.
 */

type WatcherArgs = {
  sessionId: string;
  /** Issue this session belongs to — target for the turn-end comment / commit. */
  issueId: string;
  /** Agent driving the session, or null — recorded on the finish comment. */
  agentId: string | null;
  /** The `--session-id` UUID passed to claude — names the transcript file. */
  claudeSessionId: string;
  /** Worktree the CLI runs in — encodes the transcript's project directory. */
  cwd: string;
  /** Provider CLAUDE_CONFIG_DIR, or null to use ~/.claude. */
  configDir?: string | null;
};

const watchers = new Map<string, { stop: () => void }>();

/** Absolute path of claude's transcript for a session. */
function transcriptPath(args: WatcherArgs): string {
  const base =
    args.configDir && args.configDir.trim().length > 0
      ? args.configDir
      : join(homedir(), ".claude");
  // claude encodes the project dir by replacing every non-alphanumeric
  // char in the absolute cwd with "-" (so "/" and "." both become "-").
  const slug = args.cwd.replace(/[^a-zA-Z0-9]/g, "-");
  return join(base, "projects", slug, `${args.claudeSessionId}.jsonl`);
}

type StoredEvent =
  | { type: "assistant"; message: unknown; session_id: string; parent_tool_use_id: null; uuid: string }
  | { type: "user"; message: unknown; session_id: string; parent_tool_use_id: null; uuid: string };

// Map a raw transcript line to the stored event shape the rest of the
// pipeline (event store, timeline, currentTask extractor) understands.
// Returns null for line types we don't surface (queue-operation,
// attachment, ai-title, summary, …).
function mapLine(d: Record<string, unknown>): StoredEvent | null {
  const type = d.type;
  const uuid = typeof d.uuid === "string" ? d.uuid : "";
  const sessionId = typeof d.sessionId === "string" ? d.sessionId : "";
  if ((type === "assistant" || type === "user") && d.message) {
    return {
      type,
      message: d.message,
      session_id: sessionId,
      parent_tool_use_id: null,
      uuid,
    };
  }
  return null;
}

function isUserPrompt(message: unknown): boolean {
  if (!message || typeof message !== "object") return false;
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content.trim().length > 0;
  if (Array.isArray(content)) {
    // A real user turn carries text; tool results carry tool_result blocks.
    return content.some(
      (b) =>
        typeof b === "string" ||
        (b && typeof b === "object" && (b as { type?: unknown }).type === "text"),
    );
  }
  return false;
}

// Turn lifecycle derived from a transcript line:
//   assistant + stop_reason end_turn/stop_sequence → turn finished (idle)
//   assistant otherwise (tool_use, max_tokens, streaming) → running
//   user prompt → running (a new turn just started)
function deriveStatus(d: Record<string, unknown>): AgentRunStatus | null {
  if (d.type === "assistant") {
    const stopReason = (d.message as { stop_reason?: unknown } | undefined)
      ?.stop_reason;
    return stopReason === "end_turn" || stopReason === "stop_sequence"
      ? "idle"
      : "running";
  }
  if (d.type === "user" && isUserPrompt(d.message)) return "running";
  return null;
}

// When an interactive CLI turn ends (assistant `end_turn`), run the same
// best-effort finalisation the SDK runner does per headless run: post the
// agent's final message as an issue comment, auto-commit any worktree
// changes, and bump an in_progress issue to in_review. Each step is
// independent and never throws — a turn-end shouldn't fail because a
// comment or commit hiccupped.
async function finalizeCliTurn(
  args: WatcherArgs,
  endTurnLine: Record<string, unknown>,
): Promise<void> {
  const { sessionId, issueId, agentId } = args;
  const body = extractAssistantText(endTurnLine)?.trim();
  if (body) {
    try {
      await createAgentIssueComment(issueId, agentId, sessionId, body);
      // A finished turn that produced a comment is the "ready for review"
      // signal — bump in_progress issues to in_review. Re-read first so a
      // concurrent manual status change wins over the bump.
      const issue = await findIssueById(issueId);
      if (issue && issue.status === "in_progress") {
        await updateIssueRow(issueId, { status: "in_review" });
        await refreshIssueAgentSnapshot(issueId);
      }
    } catch (err) {
      log.error("failed to post cli turn-end comment", err, { sessionId });
    }
  }

  try {
    await autoCommitIssueChanges(issueId);
  } catch (err) {
    log.error("failed to auto-commit cli turn-end changes", err, { sessionId });
  }
}

export function startCliTranscriptWatcher(args: WatcherArgs): void {
  if (watchers.has(args.sessionId)) return;
  const filePath = transcriptPath(args);

  let offset = 0;
  let buffer = "";
  let stopped = false;
  let draining = false;
  let lastStatus: AgentRunStatus | null = null;

  async function handleLine(line: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return; // partial / malformed line — skip
    }
    if (!parsed || typeof parsed !== "object") return;
    const d = parsed as Record<string, unknown>;

    const event = mapLine(d);
    if (event) {
      try {
        await persistAndBroadcast(args.sessionId, event);
      } catch (err) {
        log.error("failed to persist transcript event", err, {
          sessionId: args.sessionId,
        });
      }
    }

    const status = deriveStatus(d);
    if (status && status !== lastStatus) {
      lastStatus = status;
      try {
        await updateSessionAndPublish(args.sessionId, {
          agentRunStatus: status,
          // A finished turn isn't actively working any todo.
          ...(status === "idle" ? { currentTask: null } : {}),
        });
      } catch (err) {
        log.error("failed to update cli run status", err, {
          sessionId: args.sessionId,
        });
      }
      // A turn that just ended is the CLI equivalent of a finished run:
      // post the agent's final message as a comment and auto-commit.
      if (status === "idle") await finalizeCliTurn(args, d);
    }
  }

  async function tick(): Promise<void> {
    if (stopped || draining) return;
    let size: number;
    try {
      const st = await stat(filePath);
      size = st.size;
    } catch {
      return; // not created yet (claude writes it shortly after launch)
    }
    if (size <= offset) return;

    draining = true;
    try {
      const length = size - offset;
      const buf = Buffer.alloc(length);
      const fh = await open(filePath, "r");
      try {
        await fh.read(buf, 0, length, offset);
      } finally {
        await fh.close();
      }
      offset = size;
      buffer += buf.toString("utf8");

      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line.trim().length > 0) await handleLine(line);
      }
    } catch (err) {
      log.error("transcript tail read failed", err, {
        sessionId: args.sessionId,
        filePath,
      });
    } finally {
      draining = false;
    }
  }

  const timer = setInterval(() => void tick(), POLL_MS);
  watchers.set(args.sessionId, {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      watchers.delete(args.sessionId);
    },
  });
  log.info("started cli transcript watcher", {
    sessionId: args.sessionId,
    filePath,
  });
}

export function stopCliTranscriptWatcher(sessionId: string): void {
  watchers.get(sessionId)?.stop();
}
