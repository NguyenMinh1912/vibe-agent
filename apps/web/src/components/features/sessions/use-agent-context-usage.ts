"use client";

import type { SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import { useCallback, useRef, useState } from "react";

import { getAgentContextUsageRequest } from "@/lib/api-client";

/**
 * Live SDK `/context` breakdown — the data Claude Code's `/context`
 * slash command shows. Fetched on demand (not polled) so we don't
 * call the SDK control RPC on every render. The hook debounces rapid
 * refetches (e.g. user mashing the refresh button) to roughly one
 * request per 2 seconds.
 */
const DEBOUNCE_MS = 2000;

export type AgentContextUsageStatus = "idle" | "loading" | "live" | "stopped" | "error";

export type AgentContextUsageState = {
  status: AgentContextUsageStatus;
  data: SDKControlGetContextUsageResponse | null;
  error: string | null;
  refetch: () => Promise<void>;
};

export function useAgentContextUsage(sessionId: string): AgentContextUsageState {
  const [status, setStatus] = useState<AgentContextUsageStatus>("idle");
  const [data, setData] = useState<SDKControlGetContextUsageResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastFetchAt = useRef(0);
  const inFlight = useRef<Promise<void> | null>(null);

  const refetch = useCallback(async (): Promise<void> => {
    if (inFlight.current) return inFlight.current;
    const now = Date.now();
    if (now - lastFetchAt.current < DEBOUNCE_MS) return;
    lastFetchAt.current = now;

    setStatus("loading");
    setError(null);

    const promise = (async () => {
      try {
        const res = await getAgentContextUsageRequest(sessionId);
        if (res.status === "stopped") {
          setStatus("stopped");
          setData(null);
        } else {
          setStatus("live");
          setData(res.usage as SDKControlGetContextUsageResponse);
        }
      } catch (err) {
        setStatus("error");
        setError(err instanceof Error ? err.message : String(err));
        setData(null);
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = promise;
    return promise;
  }, [sessionId]);

  return { status, data, error, refetch };
}
