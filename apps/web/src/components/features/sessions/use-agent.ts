"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiClientError } from "@/lib/api-client";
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
import { request, subscribe, WSRequestError } from "@/lib/ws/client";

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

  useEffect(() => {
    eventsRef.current = [];
    setState(initial);
    setState((s) => ({ ...s, connected: true }));

    const unsubscribe = subscribe(
      "session-agent-events",
      { sessionId },
      (payload) => {
        const parsed = payload as AgentEventDTO;
        if (isRunStatusEvent(parsed.event)) {
          const status = parsed.event.status;
          setState((s) => ({ ...s, runStatus: status }));
          return;
        }
        eventsRef.current = [...eventsRef.current, parsed];
        const transcript = mapAgentEvents(eventsRef.current);
        const summary = computeAgentSummary(eventsRef.current);
        setState((s) => ({
          ...s,
          events: eventsRef.current,
          transcript,
          summary,
        }));
      },
      {
        onEnd: () => setState((s) => ({ ...s, connected: false })),
        onError: () => setState((s) => ({ ...s, connected: false })),
      },
    );

    return unsubscribe;
  }, [sessionId]);

  const send = useCallback(
    async (prompt: string, model?: AgentModel, mode?: AgentMode) => {
      setBusy(true);
      setState((s) => ({ ...s, error: null, runStatus: "running" }));
      try {
        await request("agent-send-message", { sessionId, prompt, model, mode });
      } catch (err) {
        setState((s) => ({
          ...s,
          runStatus: "failed",
          error:
            err instanceof ApiClientError || err instanceof WSRequestError
              ? err.message
              : "Failed to send",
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
      await request("agent-cancel-run", { sessionId });
      // Optimistically flip runStatus so the input re-enables immediately.
      // The server's synthetic run_status SSE event lands after the proc
      // exit + finish-comment write, which can be seconds long; without
      // this, clicking Stop leaves the UI stuck in "running" and the user
      // can't send another message.
      setState((s) =>
        s.runStatus === "running" ? { ...s, runStatus: "cancelled" } : s,
      );
    } catch (err) {
      setState((s) => ({
        ...s,
        error:
          err instanceof ApiClientError || err instanceof WSRequestError
            ? err.message
            : "Failed to cancel",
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
