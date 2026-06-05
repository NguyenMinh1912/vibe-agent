import "server-only";

import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import type {
  InteractiveCliAdapter,
  TranscriptCoords,
  TranscriptLocator,
} from "@vibe/cli-agents";
import { getCliAdapter } from "@vibe/cli-agents";

import { createLogger } from "@/server/log";
import type { AgentRunStatus } from "@/lib/validations/session-schema";
import type { CliTailStartRequest } from "@vibe/host-protocol";

import { persistAndBroadcast } from "./agent";
import {
  autoCommitCliTurn,
  clearCliTurn,
  clearConversationTitleSync,
  maybeUpdateConversationTitle,
  postCliTurnComment,
  recordTurn,
  takeCliTurnComment,
} from "./agent/cli-finalize";
import { applyPendingQuestionForEvent } from "./agent/pending-question";
import { updateSessionAndPublish } from "./agent/session-state";
import { findSessionById, updateSession } from "./session.repository";

const log = createLogger("cli-transcript");

// How often to poll the transcript file for newly-appended lines. The
// interactive CLI flushes its JSONL transcript as it works; a short poll
// keeps the issue-list status / timeline close to live without the
// cross-platform flakiness of fs.watch (notably under WSL).
const POLL_MS = 400;

/**
 * Tails an interactive CLI session's transcript and reconstructs the same
 * agent-event stream the SDK runtime produces: each assistant/user line is
 * persisted via the normal event store (which also extracts `currentTask`
 * from TodoWrite), and the session's `agentRunStatus` is driven from the
 * adapter's turn-status derivation (running mid-turn, succeeded once a turn
 * ends — matching the SDK runtime's terminal run status).
 *
 * The CLI-specific bits — where the transcript lives, how to parse a line,
 * how to read turn status / final text — come from the runtime's
 * {@link InteractiveCliAdapter}; everything else (the poll loop, turn-comment
 * accumulation, pending-question toggling, conversation auto-title,
 * auto-commit) is agent-neutral and lives here.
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
  /** Resolves transcript location, line parsing, status + text for this CLI. */
  adapter: InteractiveCliAdapter;
  /** Where the adapter finds this run's transcript. */
  coords: TranscriptCoords;
};

const watchers = new Map<string, { stop: () => void }>();

// Resolve a transcript locator to a concrete file path. A "file" locator is
// returned directly (it may not exist yet — the caller stats it). A
// "newest-in-dir" locator scans the directory tree for the newest file
// matching the adapter's prefix/suffix, or null when none exists yet.
async function resolveLocatorPath(
  locator: TranscriptLocator,
): Promise<string | null> {
  if (locator.kind === "file") return locator.path;
  return findNewestMatch(locator.dir, locator.prefix, locator.suffix);
}

async function findNewestMatch(
  dir: string,
  prefix: string,
  suffix: string,
): Promise<string | null> {
  let best: { path: string; mtimeMs: number } | null = null;
  async function walk(current: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return; // dir not created yet / unreadable — nothing to match
    }
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (
        entry.isFile() &&
        entry.name.startsWith(prefix) &&
        entry.name.endsWith(suffix)
      ) {
        try {
          const st = await stat(full);
          if (!best || st.mtimeMs > best.mtimeMs) {
            best = { path: full, mtimeMs: st.mtimeMs };
          }
        } catch {
          // raced with a delete — skip
        }
      }
    }
  }
  await walk(dir);
  return best ? (best as { path: string }).path : null;
}

export function startCliTranscriptWatcher(args: WatcherArgs): void {
  if (watchers.has(args.sessionId)) return;
  const { adapter } = args;
  const locator = adapter.locateTranscript(args.coords);

  // Resolved once the transcript file is found; for a "file" locator that's
  // immediate, for "newest-in-dir" it's the first tick a match appears.
  let filePath: string | null = null;
  let offset = 0;
  let buffer = "";
  let stopped = false;
  let draining = false;
  let lastStatus: AgentRunStatus | null = null;
  // Some CLIs (codex) mint their own conversation id, surfaced in the
  // transcript rather than pinned at launch. Persist it once for resume.
  let capturedSessionId = args.coords.agentSessionId;

  async function handleLine(line: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return; // partial / malformed line — skip
    }
    const result = adapter.parseLine(parsed);
    if (!result) return;

    // Persist the CLI's own discovered session id so a later relaunch can
    // resume the conversation by id (codex). Once only.
    if (result.agentSessionId && !capturedSessionId) {
      capturedSessionId = result.agentSessionId;
      try {
        await updateSession(args.sessionId, {
          agentClaudeSessionId: result.agentSessionId,
        });
      } catch (err) {
        log.error("failed to persist discovered cli session id", err, {
          sessionId: args.sessionId,
        });
      }
    }

    // The CLI's auto-generated session title (refined as the chat grows).
    // Mirror it onto conversation issues (VIBE-307). Pure metadata.
    if (result.title != null) {
      await maybeUpdateConversationTitle(
        { sessionId: args.sessionId, issueId: args.issueId },
        result.title,
      );
    }

    const event = result.event;
    if (event) {
      try {
        await persistAndBroadcast(args.sessionId, event);
      } catch (err) {
        log.error("failed to persist transcript event", err, {
          sessionId: args.sessionId,
        });
      }
    }

    const status = result.status ?? null;
    // Toggle the "agent is waiting on you" dot when the turn pauses on /
    // resumes from an AskUserQuestion prompt. Runs every line (not just on
    // a status change) because the answer event clears it without moving
    // the run status off "running".
    await applyPendingQuestionForEvent({
      sessionId: args.sessionId,
      issueId: args.issueId,
      event: event ?? parsed,
      status,
    });

    // Accumulate the turn's final message across its multi-line end-of-turn
    // group. If a new turn starts over a still-buffered end-of-turn, this
    // returns that previous turn's comment so we post it before moving on.
    const carried = recordTurn(args.sessionId, {
      status,
      turnText: result.turnText,
    });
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
      // The final-message comment is posted separately once the end-of-turn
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
    if (!filePath) {
      filePath = await resolveLocatorPath(locator);
      if (!filePath) return; // transcript not created yet
    }
    let size: number;
    try {
      const st = await stat(filePath);
      size = st.size;
    } catch {
      return; // not created yet (the CLI writes it shortly after launch)
    }
    if (size <= offset) {
      // No new bytes this tick — the transcript is quiet, so any buffered
      // end-of-turn group is complete. Post its accumulated final message now.
      // Waiting for a quiet tick (rather than firing on the first end-of-turn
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
    locator: locator.kind,
  });
}

export function stopCliTranscriptWatcher(sessionId: string): void {
  watchers.get(sessionId)?.stop();
}

/**
 * In-process implementation of `HostClient.startCliTranscriptTail`. The
 * wire request carries the runtime + transcript coordinates; the issue/agent
 * needed for turn-end finalisation are looked up from the session row
 * (the in-process watcher finalises inline, unlike the paired-host path
 * which finalises in the web ingest endpoint). No-op if the session
 * vanished between launch and this call, or the runtime isn't an
 * interactive CLI.
 */
export async function startCliTranscriptTailInProcess(
  req: CliTailStartRequest,
): Promise<void> {
  const row = await findSessionById(req.sessionId);
  if (!row) return;
  const adapter = getCliAdapter(req.runtime);
  if (!adapter) return;
  startCliTranscriptWatcher({
    sessionId: req.sessionId,
    issueId: row.issueId,
    agentId: row.agentId ?? null,
    adapter,
    coords: {
      agentSessionId: req.agentSessionId,
      cwd: req.cwd,
      stateDir: req.stateDir,
      configDir: req.configDir,
    },
  });
}
