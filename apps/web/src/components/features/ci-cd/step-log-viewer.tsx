"use client";

import { useEffect, useRef } from "react";

import type { CicdStepStatus } from "@/lib/validations/ci-cd-schema";

const PLACEHOLDER_BY_STATUS: Partial<Record<CicdStepStatus, string>> = {
  pending: "Waiting for step to start…",
  skipped: "Step was skipped because an earlier step failed.",
  cancelled: "Step was cancelled before producing any output.",
};

export function StepLogViewer({
  runId,
  stepRunId,
  stepStatus,
  hasLogs,
}: {
  runId: string;
  stepRunId: string;
  stepStatus: CicdStepStatus;
  hasLogs: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasLogs) return;
    const el = containerRef.current;
    if (!el) return;
    el.textContent = "";

    const url = `/api/v1/ci-cd/runs/${runId}/steps/${stepRunId}/stream`;
    const source = new EventSource(url, { withCredentials: true });

    source.onmessage = (e) => {
      try {
        const text = atob(e.data);
        const span = document.createElement("span");
        span.textContent = text;
        el.appendChild(span);
        el.scrollTop = el.scrollHeight;
      } catch {
        // ignore malformed frames
      }
    };

    source.onerror = () => {
      // Let the user see they're reconnecting rather than silently dying.
      const span = document.createElement("span");
      span.className = "text-amber-500";
      span.textContent = "\n[log stream disconnected — refresh to retry]\n";
      el.appendChild(span);
      source.close();
    };

    return () => {
      source.close();
    };
  }, [runId, stepRunId, hasLogs]);

  if (!hasLogs) {
    const message =
      PLACEHOLDER_BY_STATUS[stepStatus] ?? "No logs were captured for this step.";
    return (
      <div className="flex h-[200px] items-center justify-center rounded-md border bg-black p-3 font-mono text-[11px] text-muted-foreground">
        {message}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-md border bg-black p-3 font-mono text-[11px] leading-relaxed text-green-200"
    />
  );
}
