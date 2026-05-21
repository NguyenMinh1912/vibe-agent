import "server-only";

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
