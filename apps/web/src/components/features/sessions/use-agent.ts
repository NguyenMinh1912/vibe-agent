"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiClientError, listAgentEventsRequest } from "@/lib/api-client";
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

const PAGE_SIZE = 10;

type State = {
  events: AgentEventDTO[];
  transcript: TranscriptItem[];
  summary: AgentSummary;
  runStatus: AgentRunStatus;
  error: string | null;
  connected: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  initialLoading: boolean;
};

const emptySummary: AgentSummary = { tokens: null, todos: null };

const initial: State = {
  events: [],
  transcript: [],
  summary: emptySummary,
  runStatus: "idle",
  error: null,
  connected: false,
  hasMore: false,
  loadingMore: false,
  initialLoading: true,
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

function rebuildState(eventsBySeq: Map<number, AgentEventDTO>): {
  events: AgentEventDTO[];
  transcript: TranscriptItem[];
  summary: AgentSummary;
} {
  const events = [...eventsBySeq.values()].sort((a, b) => a.seq - b.seq);
  return {
    events,
    transcript: mapAgentEvents(events),
    summary: computeAgentSummary(events),
  };
}

export function useAgent(sessionId: string) {
  const [state, setState] = useState<State>(initial);
  const [busy, setBusy] = useState(false);
  // Keyed by seq so an event delivered both via the initial REST page and
  // the live WS subscription is stored once. Run-status events (seq < 0)
  // never enter this map — they update `runStatus` directly.
  const eventsRef = useRef<Map<number, AgentEventDTO>>(new Map());
  // Mirrors of the bits of `state` that loadMore needs to read
  // synchronously without depending on closure freshness — avoids
  // re-creating the callback on every state change (which would in turn
  // re-fire the scroll listener that calls it).
  const loadingMoreRef = useRef(false);
  const hasMoreRef = useRef(false);
  const initialLoadingRef = useRef(true);

  useEffect(() => {
    eventsRef.current = new Map();
    loadingMoreRef.current = false;
    hasMoreRef.current = false;
    initialLoadingRef.current = true;
    setState({ ...initial, initialLoading: true });

    let cancelled = false;

    const applyEvent = (parsed: AgentEventDTO) => {
      if (isRunStatusEvent(parsed.event)) {
        const status = parsed.event.status;
        setState((s) => ({ ...s, runStatus: status }));
        return;
      }
      if (eventsRef.current.has(parsed.seq)) return;
      eventsRef.current.set(parsed.seq, parsed);
      const next = rebuildState(eventsRef.current);
      setState((s) => ({ ...s, ...next }));
    };

    // Subscribe FIRST so any event persisted between this call and the
    // REST fetch arrives via the live channel; the seq-keyed map dedupes
    // it against whatever the fetch returns. The router handler above
    // skips history and only emits the run_status snapshot + live events.
    const unsubscribe = subscribe(
      "session-agent-events",
      { sessionId },
      (payload) => applyEvent(payload as AgentEventDTO),
      {
        onEnd: () => {
          if (cancelled) return;
          setState((s) => ({ ...s, connected: false }));
        },
        onError: () => {
          if (cancelled) return;
          setState((s) => ({ ...s, connected: false }));
        },
      },
    );
    setState((s) => ({ ...s, connected: true }));

    void (async () => {
      try {
        const page = await listAgentEventsRequest(sessionId, {
          limit: PAGE_SIZE,
        });
        if (cancelled) return;
        for (const ev of page.events) {
          if (eventsRef.current.has(ev.seq)) continue;
          eventsRef.current.set(ev.seq, ev);
        }
        const rebuilt = rebuildState(eventsRef.current);
        hasMoreRef.current = page.hasMore;
        initialLoadingRef.current = false;
        setState((s) => ({
          ...s,
          ...rebuilt,
          hasMore: page.hasMore,
          // Live events from the WS may have flipped runStatus already
          // (e.g. an exit fired during the fetch) — keep that over the
          // server's snapshot, which only reflects the moment the request
          // was served.
          runStatus: s.runStatus !== "idle" ? s.runStatus : page.runStatus,
          initialLoading: false,
        }));
      } catch (err) {
        if (cancelled) return;
        initialLoadingRef.current = false;
        setState((s) => ({
          ...s,
          initialLoading: false,
          error:
            err instanceof ApiClientError
              ? err.message
              : "Failed to load history",
        }));
      }
    })();

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessionId]);

  const loadMore = useCallback(async () => {
    // Bail out if there's nothing more, or another loadMore is already
    // in flight, or the initial fetch hasn't returned yet.
    if (
      loadingMoreRef.current ||
      !hasMoreRef.current ||
      initialLoadingRef.current
    ) {
      return;
    }
    const events = [...eventsRef.current.values()];
    if (events.length === 0) return;
    const oldestSeq = events.reduce(
      (min, ev) => (ev.seq < min ? ev.seq : min),
      events[0].seq,
    );
    loadingMoreRef.current = true;
    setState((s) => ({ ...s, loadingMore: true }));
    try {
      const page = await listAgentEventsRequest(sessionId, {
        limit: PAGE_SIZE,
        beforeSeq: oldestSeq,
      });
      let added = false;
      for (const ev of page.events) {
        if (eventsRef.current.has(ev.seq)) continue;
        eventsRef.current.set(ev.seq, ev);
        added = true;
      }
      const rebuilt = added ? rebuildState(eventsRef.current) : null;
      hasMoreRef.current = page.hasMore;
      loadingMoreRef.current = false;
      setState((s) => ({
        ...s,
        ...(rebuilt ?? {}),
        hasMore: page.hasMore,
        loadingMore: false,
      }));
    } catch (err) {
      loadingMoreRef.current = false;
      setState((s) => ({
        ...s,
        loadingMore: false,
        error:
          err instanceof ApiClientError
            ? err.message
            : "Failed to load older events",
      }));
    }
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
    hasMore: state.hasMore,
    loadingMore: state.loadingMore,
    initialLoading: state.initialLoading,
    busy,
    send,
    cancel,
    loadMore,
  };
}
