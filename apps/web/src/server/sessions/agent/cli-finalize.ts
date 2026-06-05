import "server-only";

import type { CliTurnStatus } from "@vibe/cli-agents";

import { createAgentIssueComment } from "@/server/comments";
import { getHostClientForSession } from "@/server/host";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import {
  refreshIssueAgentSnapshot,
  updateIssue,
} from "@/server/issues/issue.service";
import { createLogger } from "@/server/log";

import { autoCommitIssueChanges } from "./auto-commit";

const log = createLogger("cli-finalize");

// ---------------------------------------------------------------------------
// Final-message accumulation (VIBE-298)
//
// Different CLIs spread a turn's final message across multiple transcript
// lines. claude writes each content block of one response as its OWN line,
// all sharing the same `stop_reason`: a `[thinking, text]` end_turn response
// is TWO `end_turn` lines (thinking first with no visible text, the text
// block second). codex emits the agent's text on its own line, then a
// separate `task_complete` marker (which carries the final text). Deriving
// "succeeded" off the first signal and commenting right there either posts
// nothing or posts early.
//
// Fix: the adapter tells us, per line, the turn `status` and any `turnText`
// it contributes. We accumulate `turnText` into a per-session buffer and post
// once, after the turn's lines have drained (a quiet poll tick for the
// in-process watcher, the end of the batch for ingest), or when a new turn
// starts over a still-pending one.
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
 * Feed one parsed CLI transcript line's turn signal into the session's
 * accumulator: `turnText` (if any) is buffered, and `status === "succeeded"`
 * marks the turn ready to flush.
 *
 * Returns a comment body to post IMMEDIATELY only when this line begins a new
 * turn (a `running` signal) while a previous end-of-turn was still buffered —
 * i.e. the user replied before the quiet-tick / end-of-batch flush ran. In
 * the common case it returns null and the caller flushes via
 * {@link takeCliTurnComment} once the turn's lines have drained.
 */
export function recordTurn(
  sessionId: string,
  signal: { status?: CliTurnStatus | null; turnText?: string | null },
): string | null {
  const text = signal.turnText?.trim();
  if (signal.status === "succeeded") {
    const a = getAccum(sessionId);
    a.pending = true;
    if (text) a.parts.push(text);
    return null;
  }
  // A line that contributes text without ending the turn (codex emits the
  // agent's message before its task_complete marker): buffer it now.
  if (text) getAccum(sessionId).parts.push(text);
  if (signal.status === "running") {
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

// ---------------------------------------------------------------------------
// Conversation auto-title (VIBE-307)
//
// The interactive `claude` CLI writes an auto-generated session title into its
// transcript as `{ type: "ai-title", aiTitle }` lines, refining it as the
// conversation grows. For chat conversations (issue.kind === "conversation")
// we mirror that title onto the issue so the chat sidebar/header stops showing
// the "New conversation" placeholder. Regular work-item issues are never
// retitled.
// ---------------------------------------------------------------------------

// Placeholder a conversation is created with (mirrors the chat UI's
// DEFAULT_TITLE). We only auto-sync while the title is still this placeholder
// or equals the title we last synced — a manual rename is never clobbered.
const DEFAULT_CONVERSATION_TITLE = "New conversation";

// sessionId → the last title we synced onto the issue. Dedups the repeated
// ai-title lines claude emits each poll and lets us recognise our own writes.
const lastSyncedTitle = new Map<string, string>();
// Sessions where the user manually renamed the conversation — we stop syncing
// so we never fight a deliberate title. Cleared with the rest on watcher stop.
const titleSyncAbandoned = new Set<string>();

/**
 * Mirror claude's auto-generated session title onto a conversation issue.
 * No-op unless `issue.kind === "conversation"`. Best-effort — never throws.
 * Uses the issue *service* (not the raw repo row) so it publishes
 * `issue.updated`, retitling the chat sidebar/header live.
 */
export async function maybeUpdateConversationTitle(
  args: { sessionId: string; issueId: string },
  aiTitle: string,
): Promise<void> {
  const { sessionId, issueId } = args;
  if (titleSyncAbandoned.has(sessionId)) return;
  const title = aiTitle.trim().slice(0, 200);
  if (!title) return;
  if (lastSyncedTitle.get(sessionId) === title) return; // unchanged since last sync
  try {
    const issue = await findIssueById(issueId);
    if (!issue || issue.kind !== "conversation") return;
    const current = issue.title;
    const prior = lastSyncedTitle.get(sessionId);
    // A title that is neither the placeholder nor our own last write is a
    // manual rename — respect it and stop syncing this session.
    if (current !== DEFAULT_CONVERSATION_TITLE && current !== prior) {
      titleSyncAbandoned.add(sessionId);
      return;
    }
    if (current !== title) {
      await updateIssue(issueId, { title });
    }
    lastSyncedTitle.set(sessionId, title);
  } catch (err) {
    log.error("failed to auto-update conversation title", err, { sessionId });
  }
}

/** Drop a session's title-sync state (call when its watcher stops). */
export function clearConversationTitleSync(sessionId: string): void {
  lastSyncedTitle.delete(sessionId);
  titleSyncAbandoned.delete(sessionId);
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
