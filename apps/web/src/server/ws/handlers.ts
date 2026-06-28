import "server-only";

import {
  subscribeProjectIssues,
  type IssueEvent,
} from "@/server/issues/issue.events";
import { findIssueById } from "@/server/issues/issue.repository";
import { findProjectById } from "@/server/projects/project.repository";
import {
  subscribeIssueSessions,
  type SessionEvent,
} from "@/server/sessions/session.events";
import {
  subscribeIssueComments,
  type CommentEvent,
} from "@/server/comments/comment.events";
import {
  subscribeDocuments,
  type DocumentEvent,
} from "@/server/documents/document.events";
import {
  getUnreadCount,
  subscribeUserNotifications,
} from "@/server/notifications";
import { subscribeAgent } from "@/server/sessions/agent";
import { getSessionById } from "@/server/sessions/session.service";
import {
  getHostContextForSession,
  getHostContextForUser,
  withHostContext,
} from "@/server/host";

import type { StreamKind, StreamParams } from "@/lib/ws/protocol";

import type { StreamEmitter } from "./registry";

export type StreamHandler<K> = (
  params: K,
  emitter: StreamEmitter,
) => Promise<void> | void;

const handlers: {
  [K in StreamKind]: StreamHandler<StreamParams[K]>;
} = {
  "project-issues": async ({ projectId }, e) => {
    const project = await findProjectById(projectId);
    if (!project) return e.error("not_found", "Project not found");
    const unsubscribe = subscribeProjectIssues(projectId, (event: IssueEvent) =>
      e.emit(event),
    );
    e.signal.addEventListener("abort", unsubscribe);
  },

  "issue-sessions": async ({ issueId }, e) => {
    const issue = await findIssueById(issueId);
    if (!issue) return e.error("not_found", "Issue not found");
    const unsubscribe = subscribeIssueSessions(
      issueId,
      (event: SessionEvent) => e.emit(event),
    );
    e.signal.addEventListener("abort", unsubscribe);
  },

  "issue-comments": async ({ issueId }, e) => {
    const issue = await findIssueById(issueId);
    if (!issue) return e.error("not_found", "Issue not found");
    const unsubscribe = subscribeIssueComments(
      issueId,
      (event: CommentEvent) => e.emit(event),
    );
    e.signal.addEventListener("abort", unsubscribe);
  },

  "issue-docs": async ({ issueId }, e) => {
    const issue = await findIssueById(issueId);
    if (!issue) return e.error("not_found", "Issue not found");
    const unsubscribe = subscribeDocuments(issueId, (event: DocumentEvent) =>
      e.emit(event),
    );
    e.signal.addEventListener("abort", unsubscribe);
  },

  "session-agent-events": async ({ sessionId }, e) => {
    // History is fetched separately via GET /api/v1/sessions/[id]/agent/events
    // so the panel can paginate (last 10 first, scroll-to-top loads more).
    // This stream now only carries the synthetic run_status snapshot and
    // live events that arrive after the subscription is established. The
    // client de-duplicates by `seq` so an event persisted between the REST
    // fetch and this subscribe is harmless.

    // Subscribe to the agent bus FIRST, before any await, so:
    //   (a) live events that fire during the async setup below aren't lost
    //   (b) the abort listener attaches synchronously — without this, a
    //       client unsubscribe that arrives mid-setup races past the
    //       `signal.addEventListener("abort", …)` call, leaving an orphan
    //       bus listener forever (the spec says adding an abort listener
    //       on an already-aborted signal is a no-op).
    // The bus is a module-level singleton; calling subscribeAgent directly
    // sidesteps having to await getHostContextForSession just to get a
    // HostClient whose subscribeAgent always falls through to it anyway.
    const unsubscribe = subscribeAgent(sessionId, (ev) => e.emit(ev));
    if (e.signal.aborted) {
      unsubscribe();
      return;
    }
    e.signal.addEventListener("abort", unsubscribe, { once: true });

    const ctx = await getHostContextForSession(sessionId);
    if (e.signal.aborted) return;
    await withHostContext(ctx, async () => {
      if (e.signal.aborted) return;
      const host = ctx.client;
      const session = await getSessionById(sessionId);
      if (e.signal.aborted) return;

      const liveStatus = host.isAgentRunning(sessionId)
        ? "running"
        : session.agentRunStatus;
      e.emit({
        id: `run-status-init-${Date.now()}`,
        seq: -1,
        event: { type: "run_status", status: liveStatus, exitCode: null },
        createdAt: new Date().toISOString(),
      });
    });
  },

  "session-terminal-output": async ({ sessionId }, e) => {
    const ctx = await getHostContextForSession(sessionId);
    const stream = await withHostContext(ctx, () =>
      ctx.client.streamSessionOutput(sessionId, e.signal),
    );
    await pumpSseStream(stream, e);
  },

  "global-terminal-output": async ({ terminalId }, e) => {
    const ctx = await getHostContextForUser(e.session.user.id);
    const stream = await withHostContext(ctx, () =>
      ctx.client.streamGlobalTerminalOutput(
        terminalId,
        e.session.user.id,
        e.signal,
      ),
    );
    await pumpSseStream(stream, e);
  },

  "user-notifications": async (_params, e) => {
    const userId = e.session.user.id;
    // Send an initial unread snapshot so the bell badge is correct as
    // soon as the subscription is open, without waiting for the next
    // notification.
    try {
      const { count } = await getUnreadCount(userId);
      e.emit({ type: "notification.unread_count", count });
    } catch {
      // Ignore — the client can fetch /unread-count separately if needed.
    }
    const unsubscribe = subscribeUserNotifications(userId, (event) =>
      e.emit(event),
    );
    e.signal.addEventListener("abort", unsubscribe);
  },
};

export function getStreamHandler<K extends StreamKind>(
  kind: K,
): StreamHandler<StreamParams[K]> | undefined {
  return handlers[kind];
}

/**
 * Read SSE-framed chunks from a host-side terminal stream and emit them as
 * WS payloads:
 *   - `data: <base64>\n\n`  → `{ chunk: <base64> }`
 *   - `event: reset\n\n`    → `{ reset: true }` (client clears its terminal
 *     before the snapshot so a reconnect rebuilds the current frame instead
 *     of stacking output)
 * Heartbeat comments (`: ping`) are dropped — the WS layer has its own
 * ping/pong.
 */
async function pumpSseStream(
  stream: ReadableStream<Uint8Array>,
  e: StreamEmitter,
): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  e.signal.addEventListener("abort", onAbort);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        e.end("source_closed");
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      let idx = buffer.indexOf("\n\n");
      while (idx !== -1) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        idx = buffer.indexOf("\n\n");
        if (frame.length === 0) continue;
        if (frame.startsWith(":")) continue; // heartbeat comment
        if (frame.startsWith("event: reset")) {
          e.emit({ reset: true });
        } else if (frame.startsWith("data: ")) {
          e.emit({ chunk: frame.slice(6) });
        }
      }
    }
  } finally {
    e.signal.removeEventListener("abort", onAbort);
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
}
