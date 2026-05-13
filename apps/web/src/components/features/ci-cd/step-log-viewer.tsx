"use client";

import { useEffect, useRef } from "react";

export function StepLogViewer({
  runId,
  stepRunId,
}: {
  runId: string;
  stepRunId: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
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
  }, [runId, stepRunId]);

  return (
    <div
      ref={containerRef}
      className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-md border bg-black p-3 font-mono text-[11px] leading-relaxed text-green-200"
    />
  );
}
