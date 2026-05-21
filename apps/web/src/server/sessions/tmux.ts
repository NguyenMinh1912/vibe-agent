import "server-only";

import { truncate } from "node:fs/promises";

import { processHost } from "@/server/process";

/**
 * Backwards-compat shim for callers that still import the old `tmux*`
 * helpers. Each function routes to the web-side ProcessHost — same
 * shape, no tmux subprocess. Kept as a thin wrapper so the HostClient
 * interface (`apps/web/src/server/host/protocol.ts`) and a handful of
 * scattered callers don't have to be touched in phase 5; phase 6
 * renames the wire schemas and these wrappers go away.
 */

// Identifier conventions retained: existing sessions already in the
// DB use this shape, and the HTTP HostClient (`ws-rpc.ts`) generates
// the same names so a session created via one impl can be talked to
// via the other.
export function tmuxName(issueKey: string, sessionId: string): string {
  return `vibe-${issueKey}-${sessionId.slice(0, 8)}`;
}

export function logPath(sessionId: string): string {
  return `/tmp/vibe-${sessionId}.log`;
}

export async function tmuxHasSession(name: string): Promise<boolean> {
  return processHost.has(name);
}

export async function tmuxBootstrap(input: {
  name: string;
  cwd: string;
  command: string;
  initialPrompt: string;
  outputPath: string;
  /**
   * Carried over from the tmux contract so the HostClient interface
   * doesn't have to change in phase 5. Ignored — ProcessHost wires
   * its log sink synchronously before spawn, so the pipe-pane race
   * this delay used to work around is gone.
   */
  pipeDelayMs?: number;
}): Promise<void> {
  // Truncate any stale log left by a previous owner of the same name —
  // tmuxBootstrap used to land into a fresh tmux session, and downstream
  // tail subscribers expect the file to start at offset 0.
  await truncate(input.outputPath).catch(() => undefined);
  await processHost.start({
    name: input.name,
    cwd: input.cwd,
    command: input.command,
    logPath: input.outputPath,
    mode: "pty",
  });
  // Replicate the old "type the initialPrompt and press Enter" path
  // for parity with tmux's send-keys after bootstrap. Every active
  // caller passes "" today (the legacy claude CLI launcher is gone
  // post-VIBE-178), but keep it for surface parity.
  if (input.initialPrompt.trim().length > 0) {
    const handle = processHost.get(input.name);
    if (handle) {
      handle.write(input.initialPrompt);
      handle.write("\r");
    }
  }
}

export async function tmuxKillSession(name: string): Promise<void> {
  const handle = processHost.get(name);
  if (!handle) return;
  await handle.kill("SIGKILL").catch(() => undefined);
}

export async function tmuxSendKeysLiteral(
  name: string,
  data: string,
): Promise<void> {
  const handle = processHost.get(name);
  if (!handle) return;
  handle.write(data);
}

export async function tmuxSendKeyRaw(
  name: string,
  key: string,
): Promise<void> {
  const handle = processHost.get(name);
  if (!handle) return;
  // Translate the few named keys callers used with tmux into the
  // matching control bytes. Anything else falls through as a literal
  // so a future caller doesn't silently lose its input.
  const translated =
    key === "Enter"
      ? "\r"
      : key === "C-c"
        ? "\x03"
        : key === "C-d"
          ? "\x04"
          : key;
  handle.write(translated);
}

export async function tmuxPipePane(
  _name: string,
  _outputPath: string,
): Promise<void> {
  // No-op. ProcessHost wires the log sink synchronously before the
  // child spawns; the pipe-pane race tmux used to need this for is
  // gone. Left in place so callers like `in-process-stream.ts` keep
  // typechecking until phase 6 drops the call entirely.
}
