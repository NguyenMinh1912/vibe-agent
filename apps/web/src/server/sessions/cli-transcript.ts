import "server-only";

import { open, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { createLogger } from "@/server/log";
import type { AgentRunStatus } from "@/lib/validations/session-schema";
import type { CliTailStartRequest } from "@vibe/host-protocol";

import { persistAndBroadcast } from "./agent";
import {
  autoCommitCliTurn,
  clearCliTurn,
  clearConversationTitleSync,
  deriveCliStatus,
  maybeUpdateConversationTitle,
  postCliTurnComment,
  recordCliTurnEvent,
  takeCliTurnComment,
} from "./agent/cli-finalize";
import { applyPendingQuestionForEvent } from "./agent/pending-question";
import { updateSessionAndPublish } from "./agent/session-state";
import { findSessionById } from "./session.repository";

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
 * (running mid-turn, succeeded once a turn ends — matching the SDK
 * runtime's terminal run status).
 *
 * In-process only: the transcript lives on whichever machine runs the PTY,
 * so this watcher is meaningful when the web process owns the session.
 * When a separate host owns the PTY the equivalent tailer runs there
 * (`apps/host/src/agent/cli-tailer.ts`) and ships events through the
 * agent-events outbox; finalisation then happens in the web ingest path.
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

    // claude's auto-generated session title (refined as the chat grows).
    // Mirror it onto conversation issues (VIBE-307). Pure metadata — not a
    // timeline event — so handle it and return before the turn pipeline.
    if (d.type === "ai-title") {
      if (typeof d.aiTitle === "string") {
        await maybeUpdateConversationTitle(
          { sessionId: args.sessionId, issueId: args.issueId },
          d.aiTitle,
        );
      }
      return;
    }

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

    const status = deriveCliStatus(d);
    // Toggle the "agent is waiting on you" dot when the turn pauses on /
    // resumes from an AskUserQuestion prompt. Runs every line (not just on
    // a status change) because the answer event clears it without moving
    // the run status off "running".
    await applyPendingQuestionForEvent({
      sessionId: args.sessionId,
      issueId: args.issueId,
      event: d,
      status,
    });

    // Accumulate the turn's final message across its multi-line end_turn
    // group. If a new turn starts over a still-buffered end-of-turn, this
    // returns that previous turn's comment so we post it before moving on.
    const carried = recordCliTurnEvent(args.sessionId, d);
    if (carried) {
      await postCliTurnComment(
        {
          sessionId: args.sessionId,
          issueId: args.issueId,
          agentId: args.agentId,
        },
        carried,
      );
    }

    if (status && status !== lastStatus) {
      lastStatus = status;
      try {
        await updateSessionAndPublish(args.sessionId, {
          agentRunStatus: status,
          // A finished turn isn't actively working any todo.
          ...(status === "succeeded" ? { currentTask: null } : {}),
        });
      } catch (err) {
        log.error("failed to update cli run status", err, {
          sessionId: args.sessionId,
        });
      }
      // A turn that just ended is the CLI equivalent of a finished run:
      // auto-commit its worktree changes now (deduped by the status guard).
      // The final-message comment is posted separately once the end_turn
      // group has fully drained — see the flush in `tick()`.
      if (status === "succeeded") {
        await autoCommitCliTurn(args.sessionId, args.issueId);
      }
    }
  }

  async function flushTurnComment(): Promise<void> {
    const body = takeCliTurnComment(args.sessionId);
    if (body) {
      await postCliTurnComment(
        {
          sessionId: args.sessionId,
          issueId: args.issueId,
          agentId: args.agentId,
        },
        body,
      );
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
    if (size <= offset) {
      // No new bytes this tick — the transcript is quiet, so any buffered
      // end_turn group is complete. Post its accumulated final message now.
      // Waiting for a quiet tick (rather than firing on the first end_turn
      // line) lets the text block that follows the thinking block land first.
      await flushTurnComment();
      return;
    }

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
      // The session may stop the instant a turn ends, before a quiet tick
      // flushed its comment — post any buffered final message, then drop the
      // accumulator so it can't leak across a restart.
      void flushTurnComment().finally(() => clearCliTurn(args.sessionId));
      clearConversationTitleSync(args.sessionId);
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

/**
 * In-process implementation of `HostClient.startCliTranscriptTail`. The
 * wire request carries only the transcript coordinates; the issue/agent
 * needed for turn-end finalisation are looked up from the session row
 * (the in-process watcher finalises inline, unlike the paired-host path
 * which finalises in the web ingest endpoint). No-op if the session
 * vanished between launch and this call.
 */
export async function startCliTranscriptTailInProcess(
  req: CliTailStartRequest,
): Promise<void> {
  const row = await findSessionById(req.sessionId);
  if (!row) return;
  startCliTranscriptWatcher({
    sessionId: req.sessionId,
    issueId: row.issueId,
    agentId: row.agentId ?? null,
    claudeSessionId: req.claudeSessionId,
    cwd: req.cwd,
    configDir: req.configDir,
  });
}
