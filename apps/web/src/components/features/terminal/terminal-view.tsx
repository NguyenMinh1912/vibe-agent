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
          }
        }
      });
      intersectObs.observe(container);

      // The server begins every (re)subscription with a `reset` marker
      // followed by a current-screen snapshot, then live output. Resetting
      // on the marker is what makes a reconnect/remount rebuild the exact
      // frame instead of stacking the replayed output on the stale screen.
      let decoder = new TextDecoder();
      const handlePayload = (payload: unknown) => {
        const p = payload as { chunk?: string; reset?: boolean } | null;
        if (p?.reset === true) {
          try {
            term.reset();
            decoder = new TextDecoder();
            // Force the next refit to re-assert the PTY size (SIGWINCH →
            // repaint) since the snapshot was serialized at the live size.
            lastCols = 0;
            lastRows = 0;
            refit();
          } catch {
            // terminal disposed mid-flight — ignore
          }
          resubAttempt = 0;
          return;
        }
        const chunk = p?.chunk;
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
      };

      // A server-side `end`/`error` (e.g. the output source closed) would
      // otherwise freeze the terminal permanently — the WS client drops the
      // subscription and never replays it. Re-subscribe with capped backoff
      // so the stream self-heals; a fresh subscription replays reset+snapshot.
      const RESUB_BACKOFF_MS = [500, 1000, 2000, 4000, 8000];
      let resubAttempt = 0;
      let resubTimer: ReturnType<typeof setTimeout> | null = null;
      let currentUnsub: (() => void) | null = null;

      const scheduleResubscribe = () => {
        if (cancelled || resubTimer !== null) return;
        const delay =
          RESUB_BACKOFF_MS[Math.min(resubAttempt, RESUB_BACKOFF_MS.length - 1)];
        resubAttempt += 1;
        resubTimer = setTimeout(() => {
          resubTimer = null;
          if (cancelled) return;
          openStream();
        }, delay);
      };

      const openStream = () => {
        currentUnsub = subscribe(
          "session-terminal-output",
          { sessionId },
          handlePayload,
          {
            onEnd: (reason) => {
              currentUnsub = null;
              // "unsubscribed" is our own teardown — don't reopen.
              if (reason === "unsubscribed") return;
              scheduleResubscribe();
            },
            onError: () => {
              currentUnsub = null;
              scheduleResubscribe();
            },
          },
        );
      };
      openStream();
      const unsubscribe = () => {
        if (resubTimer !== null) clearTimeout(resubTimer);
        currentUnsub?.();
      };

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
