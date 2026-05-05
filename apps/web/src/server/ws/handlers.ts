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
import { getSessionById } from "@/server/sessions/session.service";
import { getHostClient } from "@/server/host";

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

  "session-agent-events": async ({ sessionId }, e) => {
    const host = getHostClient();
    const history = await host.getAgentHistory(sessionId);
    const session = await getSessionById(sessionId);

    for (const ev of history) {
      if (e.signal.aborted) return;
      e.emit(ev);
    }

    // Synthetic run_status (seq=-1) so a reconnecting client knows whether
    // an agent run is mid-flight even though the persisted history doesn't
    // record terminal status events. Same logic the SSE route used.
    const liveStatus = host.isAgentRunning(sessionId)
      ? "running"
      : session.agentRunStatus;
    e.emit({
      id: `run-status-init-${Date.now()}`,
      seq: -1,
      event: { type: "run_status", status: liveStatus, exitCode: null },
      createdAt: new Date().toISOString(),
    });

    let lastSeq = history.length > 0 ? history[history.length - 1].seq : -1;
    const unsubscribe = host.subscribeAgent(sessionId, (ev) => {
      if (ev.seq >= 0 && ev.seq <= lastSeq) return;
      if (ev.seq > lastSeq) lastSeq = ev.seq;
      e.emit(ev);
    });
    e.signal.addEventListener("abort", unsubscribe);
  },

  "session-terminal-output": async ({ sessionId }, e) => {
    const stream = await getHostClient().streamSessionOutput(
      sessionId,
      e.signal,
    );
    await pumpSseStream(stream, e);
  },

  "global-terminal-output": async ({ terminalId }, e) => {
    const stream = await getHostClient().streamGlobalTerminalOutput(
      terminalId,
      e.session.user.id,
      e.signal,
    );
    await pumpSseStream(stream, e);
  },
};

export function getStreamHandler<K extends StreamKind>(
  kind: K,
): StreamHandler<StreamParams[K]> | undefined {
  return handlers[kind];
}

/**
 * Read SSE-framed `data: <base64>\n\n` chunks from a host-side stream and
 * emit each base64 string as a WS payload. Heartbeat comments (`: ping`)
 * are dropped — the WS layer has its own ping/pong.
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
        if (frame.startsWith("data: ")) {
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
