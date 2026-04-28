"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  ApiClientError,
  cancelAgentRunRequest,
  sendAgentMessageRequest,
} from "@/lib/api-client";
import {
  computeAgentSummary,
  mapAgentEvents,
  type AgentSummary,
  type TranscriptItem,
} from "@/lib/sessions/agent-mapper";
import type {
  AgentEventDTO,
  AgentMode,
  AgentModel,
  AgentRunStatus,
} from "@/lib/validations/session-schema";

type State = {
  events: AgentEventDTO[];
  transcript: TranscriptItem[];
  summary: AgentSummary;
  runStatus: AgentRunStatus;
  error: string | null;
  connected: boolean;
};

const emptySummary: AgentSummary = { tokens: null, todos: null };

const initial: State = {
  events: [],
  transcript: [],
  summary: emptySummary,
  runStatus: "idle",
  error: null,
  connected: false,
};

type RunStatusEvent = {
  type: "run_status";
  status: AgentRunStatus;
  exitCode: number | null;
};

function isRunStatusEvent(e: unknown): e is RunStatusEvent {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { type?: unknown }).type === "run_status"
  );
}

export function useAgent(sessionId: string) {
  const [state, setState] = useState<State>(initial);
  const [busy, setBusy] = useState(false);
  const eventsRef = useRef<AgentEventDTO[]>([]);
  const seenSeqsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    eventsRef.current = [];
    seenSeqsRef.current = new Set();
    setState(initial);

    const es = new EventSource(`/api/v1/sessions/${sessionId}/agent/events`);

    es.onopen = () => {
      setState((s) => ({ ...s, connected: true }));
    };

    es.onmessage = (ev) => {
      let parsed: AgentEventDTO;
      try {
        parsed = JSON.parse(ev.data) as AgentEventDTO;
      } catch {
        return;
      }
      if (isRunStatusEvent(parsed.event)) {
        const status = parsed.event.status;
        setState((s) => ({ ...s, runStatus: status }));
        return;
      }
      // EventSource auto-reconnects after transient errors, and the server
      // replays the full event history on every connect. Dedupe by `seq`
      // (monotonic per session) so a reconnect doesn't double up events,
      // which would produce duplicate React keys like `ev-35-0`.
      if (seenSeqsRef.current.has(parsed.seq)) return;
      seenSeqsRef.current.add(parsed.seq);
      eventsRef.current = [...eventsRef.current, parsed];
      const transcript = mapAgentEvents(eventsRef.current);
      const summary = computeAgentSummary(eventsRef.current);
      // If we just received a user/assistant/result event, the run is at
      // least "running" until close. Only the close event flips it back.
      setState((s) => ({
        ...s,
        events: eventsRef.current,
        transcript,
        summary,
      }));
    };

    es.onerror = () => {
      setState((s) => ({ ...s, connected: false }));
    };

    return () => {
      es.close();
    };
  }, [sessionId]);

  const send = useCallback(
    async (prompt: string, model?: AgentModel, mode?: AgentMode) => {
      setBusy(true);
      setState((s) => ({ ...s, error: null, runStatus: "running" }));
      try {
        await sendAgentMessageRequest(sessionId, { prompt, model, mode });
      } catch (err) {
        setState((s) => ({
          ...s,
          runStatus: "failed",
          error:
            err instanceof ApiClientError ? err.message : "Failed to send",
        }));
      } finally {
        setBusy(false);
      }
    },
    [sessionId],
  );

  const cancel = useCallback(async () => {
    setBusy(true);
    try {
      await cancelAgentRunRequest(sessionId);
    } catch (err) {
      setState((s) => ({
        ...s,
        error:
          err instanceof ApiClientError ? err.message : "Failed to cancel",
      }));
    } finally {
      setBusy(false);
    }
  }, [sessionId]);

  return {
    transcript: state.transcript,
    summary: state.summary,
    runStatus: state.runStatus,
    error: state.error,
    connected: state.connected,
    busy,
    send,
    cancel,
  };
}
