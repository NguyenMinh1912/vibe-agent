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

/**
 * Run the same best-effort finalisation the SDK runner does per headless
 * run, but for one interactive CLI turn that just ended (assistant
 * `end_turn`): post the agent's final message as an issue comment,
 * auto-commit any worktree changes, and bump an in_progress issue to
 * in_review. Each step is independent and never throws — a turn-end
 * shouldn't fail because a comment or commit hiccupped.
 *
 * `endTurnEvent` is the assistant transcript line / stored event that
 * ended the turn; its text is what we comment.
 */
export async function finalizeCliTurn(
  args: { sessionId: string; issueId: string; agentId: string | null },
  endTurnEvent: unknown,
): Promise<void> {
  const { sessionId, issueId, agentId } = args;
  const body = extractAssistantText(endTurnEvent)?.trim();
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
    // The worktree lives on the session's host, not necessarily the
    // request's ambient host — resolve the owning host explicitly.
    const host = await getHostClientForSession(sessionId);
    await autoCommitIssueChanges(issueId, host);
  } catch (err) {
    log.error("failed to auto-commit cli turn-end changes", err, { sessionId });
  }
}
