"use client";

import "@xterm/xterm/css/xterm.css";

import { useEffect, useRef } from "react";

import { request, subscribe } from "@/lib/ws/client";

type Props = {
  terminalId: string;
};

export function GlobalTerminalView({ terminalId }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    const cleanups: Array<() => void> = [];

    void (async () => {
      const { Terminal } = await import("@xterm/xterm");
      const { FitAddon } = await import("@xterm/addon-fit");
      if (cancelled) return;

      const term = new Terminal({
        cursorBlink: true,
        convertEol: false,
        fontFamily:
          'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
        fontSize: 13,
        theme: { background: "#0b0b0c" },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(container);
      try {
        fit.fit();
      } catch {
        // container may not have layout yet — ResizeObserver retries below.
      }
      term.focus();

      const resizeObs = new ResizeObserver(() => {
        try {
          fit.fit();
        } catch {
          // ignore — retry on next observation
        }
      });
      resizeObs.observe(container);

      const decoder = new TextDecoder();
      const unsubscribe = subscribe(
        "global-terminal-output",
        { terminalId },
        (payload) => {
          const chunk = (payload as { chunk?: string } | null)?.chunk;
          if (typeof chunk !== "string") return;
          try {
            const binary = atob(chunk);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
              bytes[i] = binary.charCodeAt(i);
            }
            term.write(decoder.decode(bytes, { stream: true }));
          } catch {
            // bad frame — skip
          }
        },
      );

      let inputBuffer = "";
      let flushTimer: ReturnType<typeof setTimeout> | null = null;
      const FLUSH_INTERVAL_MS = 30;

      const flushInput = () => {
        if (flushTimer !== null) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        if (inputBuffer.length === 0) return;
        const data = inputBuffer;
        inputBuffer = "";
        void request("global-terminal-input", { terminalId, data }).catch(
          () => undefined,
        );
      };

      const dataDisposable = term.onData((d) => {
        inputBuffer += d;
        if (flushTimer === null) {
          flushTimer = setTimeout(flushInput, FLUSH_INTERVAL_MS);
        }
      });

      cleanups.push(
        () => dataDisposable.dispose(),
        () => flushInput(),
        () => resizeObs.disconnect(),
        () => unsubscribe(),
        () => term.dispose(),
      );
    })();

    return () => {
      cancelled = true;
      while (cleanups.length) {
        const fn = cleanups.pop();
        try {
          fn?.();
        } catch {
          // ignore
        }
      }
    };
  }, [terminalId]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full overflow-hidden bg-[#0b0b0c] p-2"
      data-global-terminal-host
    />
  );
}
