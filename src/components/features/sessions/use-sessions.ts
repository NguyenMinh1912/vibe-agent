"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  ApiClientError,
  deleteSessionRequest,
  listSessionsRequest,
  startSessionRequest,
  stopSessionRequest,
} from "@/lib/api-client";
import type { SessionDTO } from "@/lib/validations/session-schema";

type State = {
  sessions: SessionDTO[];
  loading: boolean;
  error: string | null;
};

type StreamEvent =
  | { type: "session.created"; session: SessionDTO }
  | { type: "session.updated"; session: SessionDTO }
  | { type: "session.deleted"; sessionId: string };

function applyStreamEvent(
  sessions: SessionDTO[],
  event: StreamEvent,
): SessionDTO[] {
  if (event.type === "session.deleted") {
    return sessions.filter((s) => s.id !== event.sessionId);
  }
  // created / updated — both upsert. The newest creation goes to the
  // front; an update preserves position.
  const idx = sessions.findIndex((s) => s.id === event.session.id);
  if (idx === -1) {
    return event.type === "session.created"
      ? [event.session, ...sessions]
      : sessions;
  }
  const next = sessions.slice();
  next[idx] = event.session;
  return next;
}

export function useSessions(issueId: string) {
  const [state, setState] = useState<State>({
    sessions: [],
    loading: true,
    error: null,
  });
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refetch = useCallback(async () => {
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const sessions = await listSessionsRequest(issueId);
      if (ctl.signal.aborted) return;
      setState({ sessions, loading: false, error: null });
    } catch (err) {
      if (ctl.signal.aborted) return;
      setState({
        sessions: [],
        loading: false,
        error: err instanceof ApiClientError ? err.message : "Failed to load",
      });
    }
  }, [issueId]);

  useEffect(() => {
    void refetch();
    return () => abortRef.current?.abort();
  }, [refetch]);

  // Subscribe to server-pushed session events so sessions spawned by other
  // entry points (e.g. comment @mention triggers) appear without a manual
  // refresh, and run-status badges stay live.
  useEffect(() => {
    const es = new EventSource(`/api/v1/issues/${issueId}/sessions/stream`);
    es.onmessage = (ev) => {
      let parsed: StreamEvent;
      try {
        parsed = JSON.parse(ev.data) as StreamEvent;
      } catch {
        return;
      }
      setState((s) => ({ ...s, sessions: applyStreamEvent(s.sessions, parsed) }));
    };
    return () => {
      es.close();
    };
  }, [issueId]);

  const start = useCallback(
    async (opts?: { agentId?: string }) => {
      setBusy(true);
      setState((s) => ({ ...s, error: null }));
      try {
        const session = await startSessionRequest({
          issueId,
          agentId: opts?.agentId,
        });
        setState((s) => ({
          ...s,
          sessions: applyStreamEvent(s.sessions, {
            type: "session.created",
            session,
          }),
        }));
        return session;
      } catch (err) {
        setState((s) => ({
          ...s,
          error:
            err instanceof ApiClientError ? err.message : "Failed to start",
        }));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [issueId],
  );

  const stop = useCallback(async (id: string) => {
    setBusy(true);
    try {
      const session = await stopSessionRequest(id);
      setState((s) => ({
        ...s,
        sessions: s.sessions.map((x) => (x.id === id ? session : x)),
      }));
    } catch (err) {
      setState((s) => ({
        ...s,
        error: err instanceof ApiClientError ? err.message : "Failed to stop",
      }));
    } finally {
      setBusy(false);
    }
  }, []);

  const replaceSession = useCallback((session: SessionDTO) => {
    setState((s) => ({
      ...s,
      sessions: s.sessions.map((x) => (x.id === session.id ? session : x)),
    }));
  }, []);

  const remove = useCallback(async (id: string) => {
    setBusy(true);
    try {
      await deleteSessionRequest(id);
      setState((s) => ({
        ...s,
        sessions: s.sessions.filter((x) => x.id !== id),
      }));
    } catch (err) {
      setState((s) => ({
        ...s,
        error:
          err instanceof ApiClientError ? err.message : "Failed to delete",
      }));
    } finally {
      setBusy(false);
    }
  }, []);

  return {
    sessions: state.sessions,
    loading: state.loading,
    error: state.error,
    busy,
    refetch,
    replaceSession,
    start,
    stop,
    remove,
  };
}
