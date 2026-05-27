"use client";

import { useEffect, useRef, useState } from "react";

import {
  computeAgentSummary,
  type AgentSummary,
} from "@/lib/sessions/agent-mapper";
import type { AgentEventDTO } from "@/lib/validations/session-schema";
import { subscribe } from "@/lib/ws/client";

const EMPTY_SUMMARY: AgentSummary = { tokens: null, todos: null };

type SessionStatus = {
  /** Latest model / token / todo snapshot derived from the agent events. */
  summary: AgentSummary;
  /** Whether the live event subscription is currently connected. */
  connected: boolean;
};

function isRunStatusEvent(event: unknown): boolean {
  return (
    typeof event === "object" &&
    event !== null &&
    (event as { type?: unknown }).type === "run_status"
  );
}

/**
 * Lightweight companion to `useAgent` for the session status line. It
 * subscribes to the same `session-agent-events` channel but keeps only what
 * the status bar needs — the running `AgentSummary` (model + token/context
 * usage) and the connection flag — instead of retaining the full transcript.
 *
 * Run status itself is NOT sourced here: it rides on the session row
 * (`session.agentRunStatus`), kept live via the `issue-sessions` channel,
 * which is the uniform source for both SDK and CLI runtimes. This hook only
 * fills in the token/context segment, which is event-derived.
 */
export function useSessionStatus(sessionId: string): SessionStatus {
  const [summary, setSummary] = useState<AgentSummary>(EMPTY_SUMMARY);
  const [connected, setConnected] = useState(true);
  // Keyed by seq so an event delivered more than once is stored once; the
  // summary is recomputed from the accumulated events on each new arrival.
  const eventsRef = useRef<Map<number, AgentEventDTO>>(new Map());

  // Reset accumulated state when switching sessions — done during render
  // (React's recommended pattern) rather than synchronously in the effect.
  const [trackedId, setTrackedId] = useState(sessionId);
  if (trackedId !== sessionId) {
    setTrackedId(sessionId);
    setSummary(EMPTY_SUMMARY);
    setConnected(true);
  }

  useEffect(() => {
    // Clear the per-session accumulator on (re)subscribe. Touching the ref
    // here (not during render) keeps the lint rules happy.
    eventsRef.current = new Map();
    let cancelled = false;

    const apply = (parsed: AgentEventDTO) => {
      // run_status events carry no usage and may reuse a seq — skip them.
      if (isRunStatusEvent(parsed.event)) return;
      if (eventsRef.current.has(parsed.seq)) return;
      eventsRef.current.set(parsed.seq, parsed);
      const events = [...eventsRef.current.values()].sort(
        (a, b) => a.seq - b.seq,
      );
      setSummary(computeAgentSummary(events));
    };

    const unsubscribe = subscribe(
      "session-agent-events",
      { sessionId },
      (payload) => apply(payload as AgentEventDTO),
      {
        onEnd: () => {
          if (!cancelled) setConnected(false);
        },
        onError: () => {
          if (!cancelled) setConnected(false);
        },
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessionId]);

  return { summary, connected };
}
