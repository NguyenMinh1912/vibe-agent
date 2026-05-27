"use client";

import { useEffect, useRef } from "react";

import { markIssueQuestionsSeenRequest } from "@/lib/api-client/issues";

// Fires the "I've seen the agent's question" signal once per issue when the
// user views it with an outstanding AskUserQuestion prompt — clearing the
// pending-question dot (VIBE-281). Mounted by the issue drawer and the
// session detail view. Best-effort: a failed POST is retried on the next
// view since we drop the id from the seen set.
export function useMarkQuestionSeen(
  issueId: string | null,
  hasPendingQuestion: boolean,
): void {
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!issueId || !hasPendingQuestion) return;
    if (seen.current.has(issueId)) return;
    seen.current.add(issueId);
    void markIssueQuestionsSeenRequest(issueId).catch(() => {
      seen.current.delete(issueId);
    });
  }, [issueId, hasPendingQuestion]);
}
