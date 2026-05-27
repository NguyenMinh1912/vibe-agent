import "server-only";

import type { AgentRunStatus } from "@/lib/validations/session-schema";
import { createLogger } from "@/server/log";

import { findSessionById } from "../session.repository";
import { publishSessionEvent } from "../session.events";
import { updateSessionAndPublish } from "./session-state";

const log = createLogger("pending-question");

// Claude Code's built-in tool that pauses the interactive turn to ask the
// user a multiple-choice question. It surfaces only in the terminal and the
// session transcript — there is no comment to key off — so we detect it
// from the relayed assistant event.
const ASK_USER_QUESTION_TOOL = "AskUserQuestion";

// True when an assistant transcript event contains an AskUserQuestion
// tool_use block. Mirrors the TodoWrite walk in event-store/ingest: the
// stored event is `{ type, message: { content: [...] } }`.
export function assistantHasAskUserQuestion(event: unknown): boolean {
  if (!event || typeof event !== "object") return false;
  const ev = event as { type?: unknown; message?: unknown };
  if (ev.type !== "assistant") return false;
  const content = (ev.message as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return false;
  return content.some(
    (block) =>
      block &&
      typeof block === "object" &&
      (block as { type?: unknown }).type === "tool_use" &&
      (block as { name?: unknown }).name === ASK_USER_QUESTION_TOOL,
  );
}

// First question's text from an AskUserQuestion tool_use, for the
// notification body. Null when the shape isn't what we expect.
export function extractQuestionSnippet(event: unknown): string | null {
  if (!event || typeof event !== "object") return null;
  const ev = event as { message?: unknown };
  const content = (ev.message as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return null;
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (b.type !== "tool_use" || b.name !== ASK_USER_QUESTION_TOOL) continue;
    const questions = (b.input as { questions?: unknown } | undefined)
      ?.questions;
    if (!Array.isArray(questions)) continue;
    for (const q of questions) {
      if (q && typeof q === "object") {
        const text = (q as { question?: unknown }).question;
        if (typeof text === "string" && text.trim()) return text.trim();
      }
    }
  }
  return null;
}

// Decide the pending-question transition implied by a single transcript
// event and apply it. Called from both the in-process CLI watcher and the
// paired-host ingest path for cli-runtime sessions.
//
//   - assistant event carrying AskUserQuestion → set pendingQuestionAt
//   - a `user` event (the answer / next prompt) or a terminal run status
//     (succeeded/failed/cancelled) → clear it
//   - anything else → leave it untouched
//
// We read the current value first so we only write (and publish) on an
// actual change, and so the notification fires exactly once on the
// null→pending transition. Never throws — a transcript tick must not fail
// because this side effect hiccupped.
export async function applyPendingQuestionForEvent(args: {
  sessionId: string;
  issueId: string;
  event: unknown;
  status: AgentRunStatus | null;
}): Promise<void> {
  const { sessionId, issueId, event, status } = args;
  const isUserEvent =
    !!event &&
    typeof event === "object" &&
    (event as { type?: unknown }).type === "user";
  const isTerminal =
    status === "succeeded" || status === "failed" || status === "cancelled";

  let intent: "set" | "clear" | "none" = "none";
  if (assistantHasAskUserQuestion(event)) intent = "set";
  else if (isUserEvent || isTerminal) intent = "clear";
  if (intent === "none") return;

  try {
    const current = await findSessionById(sessionId);
    if (!current) return;
    const isPending = current.pendingQuestionAt != null;

    if (intent === "set" && !isPending) {
      await updateSessionAndPublish(sessionId, { pendingQuestionAt: new Date() });
      publishSessionEvent(issueId, {
        type: "session.pending_question",
        sessionId,
        issueId,
        questionSnippet: extractQuestionSnippet(event),
      });
    } else if (intent === "clear" && isPending) {
      await updateSessionAndPublish(sessionId, { pendingQuestionAt: null });
    }
  } catch (err) {
    log.error("failed to apply pending-question transition", err, {
      sessionId,
      issueId,
      intent,
    });
  }
}
