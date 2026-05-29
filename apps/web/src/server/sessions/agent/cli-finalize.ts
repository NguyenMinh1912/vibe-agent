import "server-only";

import type { AgentRunStatus } from "@/lib/validations/session-schema";
import { createAgentIssueComment } from "@/server/comments";
import { getHostClientForSession } from "@/server/host";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import { refreshIssueAgentSnapshot } from "@/server/issues/issue.service";
import { createLogger } from "@/server/log";

import { autoCommitIssueChanges } from "./auto-commit";
import { extractAssistantText } from "./finish-comment";

const log = createLogger("cli-finalize");

// True when a `user` transcript event is a real user turn (carries text)
// rather than a tool_result the agent fed back to itself.
function isUserPrompt(message: unknown): boolean {
  if (!message || typeof message !== "object") return false;
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content.trim().length > 0;
  if (Array.isArray(content)) {
    return content.some(
      (b) =>
        typeof b === "string" ||
        (b && typeof b === "object" && (b as { type?: unknown }).type === "text"),
    );
  }
  return false;
}

/**
 * Turn lifecycle derived from a stored CLI event (`{ type, message }`):
 *   assistant + stop_reason end_turn/stop_sequence → turn finished (succeeded)
 *   assistant otherwise (tool_use, max_tokens, streaming) → running
 *   user prompt → running (a new turn just started)
 *   anything else → null (no status signal)
 *
 * A finished interactive turn maps to "succeeded" (not "idle") so the CLI
 * runtime reports the same terminal run status as the SDK runtime's
 * end-of-run — the UI badge, mention gating, and issue-list status all
 * treat a done CLI turn exactly like a done headless run (VIBE-253).
 *
 * Works on both the raw transcript line (web in-process watcher) and the
 * relayed stored event (paired-host ingest) — both carry `type` +
 * `message` in the same shape.
 */
export function deriveCliStatus(event: unknown): AgentRunStatus | null {
  if (!event || typeof event !== "object") return null;
  const d = event as { type?: unknown; message?: unknown };
  if (d.type === "assistant") {
    const stopReason = (d.message as { stop_reason?: unknown } | undefined)
      ?.stop_reason;
    return stopReason === "end_turn" || stopReason === "stop_sequence"
      ? "succeeded"
      : "running";
  }
  if (d.type === "user" && isUserPrompt(d.message)) return "running";
  return null;
}

// ---------------------------------------------------------------------------
// Final-message accumulation (VIBE-298)
//
// claude writes each content block of a single assistant response as its
// OWN transcript line, and every one of those lines carries the same
// `stop_reason`. So an `end_turn` response shaped `[thinking, text]` is
// emitted as TWO `end_turn` lines: the thinking block first (no visible
// text), the text block second. Deriving "succeeded" off the first line and
// commenting its text right there posts nothing — the real final message is
// on the *next* line, which a naive `status !== lastStatus` guard then skips
// because the status is already "succeeded". That dropped the finish comment
// whenever the final turn happened to think before answering.
//
// Fix: accumulate the text of every `end_turn` line into a per-session
// buffer and post once, after the turn's lines have drained (a quiet poll
// tick for the in-process watcher, the end of the batch for ingest), or when
// a new turn starts over a still-pending one.
// ---------------------------------------------------------------------------

type CliTurnAccum = { parts: string[]; pending: boolean };

const turnAccums = new Map<string, CliTurnAccum>();

function getAccum(sessionId: string): CliTurnAccum {
  let a = turnAccums.get(sessionId);
  if (!a) {
    a = { parts: [], pending: false };
    turnAccums.set(sessionId, a);
  }
  return a;
}

// Drain the buffer: join the accumulated end_turn text and reset the
// accumulator. Returns the comment body, or null when nothing usable was
// collected (a turn that ended with only thinking / tool output).
function drainAccum(a: CliTurnAccum): string | null {
  const text = a.parts.join("\n").trim();
  a.parts = [];
  a.pending = false;
  return text || null;
}

/**
 * Feed one CLI transcript event into the session's turn accumulator.
 *
 * Returns a comment body to post IMMEDIATELY only when this event begins a
 * new turn (a `running` event) while a previous end-of-turn was still
 * buffered — i.e. the user replied before the quiet-tick / end-of-batch
 * flush ran. In the common case it returns null and the caller flushes via
 * {@link takeCliTurnComment} once the turn's lines have drained.
 */
export function recordCliTurnEvent(
  sessionId: string,
  event: unknown,
): string | null {
  const status = deriveCliStatus(event);
  if (status === "succeeded") {
    const a = getAccum(sessionId);
    a.pending = true;
    const txt = extractAssistantText(event)?.trim();
    if (txt) a.parts.push(txt);
    return null;
  }
  if (status === "running") {
    const a = turnAccums.get(sessionId);
    // A new turn started over a buffered (but unflushed) end-of-turn: flush
    // it now so its comment isn't clobbered by the incoming turn. Also clears
    // a stale text-less pending turn so it can't bleed into the new one.
    if (a?.pending) return drainAccum(a);
  }
  return null;
}

/**
 * Flush the session's buffered end-of-turn comment, if the turn has drained
 * (we've seen at least one text block). Returns the comment body or null.
 * Idempotent — a second call after a flush returns null.
 */
export function takeCliTurnComment(sessionId: string): string | null {
  const a = turnAccums.get(sessionId);
  if (!a || !a.pending || a.parts.length === 0) return null;
  return drainAccum(a);
}

/** Drop a session's accumulator (call when its watcher stops). */
export function clearCliTurn(sessionId: string): void {
  turnAccums.delete(sessionId);
}

/**
 * Auto-commit any worktree changes left by a finished CLI turn. Best-effort
 * — a turn-end shouldn't fail because a commit hiccupped — and routed to the
 * host that OWNS the session's worktree (not the request's ambient host).
 */
export async function autoCommitCliTurn(
  sessionId: string,
  issueId: string,
): Promise<void> {
  try {
    const host = await getHostClientForSession(sessionId);
    await autoCommitIssueChanges(issueId, host);
  } catch (err) {
    log.error("failed to auto-commit cli turn-end changes", err, { sessionId });
  }
}

/**
 * Post the agent's final message for a finished CLI turn as an issue comment
 * and, on success, bump an in_progress issue to in_review (the "ready for
 * review" signal). Best-effort and never throws. `body` is the accumulated
 * end-of-turn text from {@link recordCliTurnEvent}/{@link takeCliTurnComment};
 * an empty body is a no-op.
 */
export async function postCliTurnComment(
  args: { sessionId: string; issueId: string; agentId: string | null },
  body: string,
): Promise<void> {
  const { sessionId, issueId, agentId } = args;
  const text = body.trim();
  if (!text) return;
  try {
    await createAgentIssueComment(issueId, agentId, sessionId, text);
    // Re-read first so a concurrent manual status change wins over the bump.
    const issue = await findIssueById(issueId);
    if (issue && issue.status === "in_progress") {
      await updateIssueRow(issueId, { status: "in_review" });
      await refreshIssueAgentSnapshot(issueId);
    }
  } catch (err) {
    log.error("failed to post cli turn-end comment", err, { sessionId });
  }
}
