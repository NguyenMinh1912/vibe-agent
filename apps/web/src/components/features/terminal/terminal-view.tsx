"use client";

import "@xterm/xterm/css/xterm.css";

import { useEffect, useRef } from "react";

import { useTheme } from "@/components/layout/theme-provider";
import { getXtermTheme } from "@/lib/xterm-theme";
import { request, subscribe } from "@/lib/ws/client";

type Props = {
  sessionId: string;
  // Whether to grab keyboard focus when the terminal mounts. Defaults to
  // true. Set false when several terminals share a screen (e.g. multiple
  // live CLI cards) so they don't fight over the cursor — the user focuses
  // one by clicking it.
  autoFocus?: boolean;
};

export function TerminalView({ sessionId, autoFocus = true }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<import("@xterm/xterm").Terminal | null>(null);
  const { resolvedTheme } = useTheme();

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
        theme: getXtermTheme(resolvedTheme),
      });
      termRef.current = term;
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(container);

      // Forward the fitted dimensions to the PTY so server-side programs
      // (notably the interactive `claude` TUI) render at the right size.
      // Deduped so we only send on an actual change.
      let lastCols = 0;
      let lastRows = 0;
      const sendResize = () => {
        const { cols, rows } = term;
        if (cols < 1 || rows < 1) return;
        if (cols === lastCols && rows === lastRows) return;
        lastCols = cols;
        lastRows = rows;
        void request("session-terminal-resize", {
          sessionId,
          cols,
          rows,
        }).catch(() => undefined);
      };

      const refit = () => {
        try {
          fit.fit();
          sendResize();
        } catch {
          // container may not have layout yet — ResizeObserver / IO retries.
        }
      };

      refit();
      if (autoFocus) term.focus();

      const resizeObs = new ResizeObserver(() => refit());
      resizeObs.observe(container);

      // When the terminal becomes visible after being mounted in (or
      // collapsed into) a hidden container — e.g. tab swap, drawer open,
      // panel reopen — ResizeObserver may not fire reliably for the
      // display:none → display:block transition. IntersectionObserver
      // catches that case and forces a re-fit on the next frame so the
      // PTY and renderer agree on the new size.
      const intersectObs = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            requestAnimationFrame(refit);
            // Re-grab keyboard focus when a kept-mounted terminal becomes
            // visible again (tab swap, panel reopen). Mount-time focus alone
            // leaves focus on the tab button, so typing is ignored until the
            // user clicks the terminal body.
            if (autoFocus) term.focus();
          }
        }
      });
      intersectObs.observe(container);

      const decoder = new TextDecoder();
      const unsubscribe = subscribe(
        "session-terminal-output",
        { sessionId },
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
        {
          // On reconnect the server replays the whole log from byte 1, so
          // clear the existing buffer first — otherwise the (alt-screen) TUI
          // re-paints on top of itself and renders garbled. Reset the resize
          // dedup + re-fit so the new size is re-sent for the clean repaint.
          onResubscribe: () => {
            term.reset();
            lastCols = 0;
            lastRows = 0;
            refit();
          },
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
        void request("session-terminal-input", { sessionId, data }).catch(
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
        () => intersectObs.disconnect(),
        () => unsubscribe(),
        () => {
          termRef.current = null;
        },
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
    // resolvedTheme is captured at terminal-creation time; live updates are
    // applied by the separate effect below so a theme switch doesn't rebuild
    // the PTY connection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = getXtermTheme(resolvedTheme);
  }, [resolvedTheme]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full overflow-hidden bg-editor-terminal-background p-2"
      data-terminal-host
    />
  );
}
