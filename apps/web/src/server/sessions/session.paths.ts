import "server-only";

import { ApiError } from "@/lib/api";

import type { HostClient } from "@/server/host/protocol";

/**
 * Path / identifier conventions for session-shell ProcessHost handles.
 * Kept in lockstep with `apps/web/src/server/host/ws-rpc.ts` and the
 * HostClient impls so a session created via one path is reachable via
 * the other.
 */

export function processName(issueKey: string, sessionId: string): string {
  return `vibe-${issueKey}-${sessionId.slice(0, 8)}`;
}

export function logPath(sessionId: string): string {
  return `/tmp/vibe-${sessionId}.log`;
}

/**
 * Start a session-shell process, picking a non-colliding handle name.
 * Falls back to the full-UUID name if the short-prefix one is taken or
 * if the registry rejects the start as a conflict (covers the
 * has→start TOCTOU between concurrent startSession calls).
 */
export async function startSessionProcess(
  host: HostClient,
  args: {
    issueKey: string;
    sessionId: string;
    cwd: string;
    command: string;
    /** Extra env merged onto the host env (e.g. CLAUDE_CONFIG_DIR for cli). */
    env?: Record<string, string>;
  },
): Promise<string> {
  const shortName = processName(args.issueKey, args.sessionId);
  const longName = `vibe-${args.issueKey}-${args.sessionId}`;
  const preferred = (await host.processHas(shortName)) ? longName : shortName;
  try {
    await host.processStart({
      name: preferred,
      cwd: args.cwd,
      command: args.command,
      env: args.env,
      initialPrompt: "",
      outputPath: logPath(args.sessionId),
    });
    return preferred;
  } catch (err) {
    if (preferred === longName || !isConflict(err)) throw err;
    // Lost the has→start race against another caller. Retry once
    // with the long-form name.
    await host.processStart({
      name: longName,
      cwd: args.cwd,
      command: args.command,
      env: args.env,
      initialPrompt: "",
      outputPath: logPath(args.sessionId),
    });
    return longName;
  }
}

function isConflict(err: unknown): boolean {
  return err instanceof ApiError && err.code === "CONFLICT";
}
