import "server-only";

import type { AgentLaunchResponse } from "@vibe/host-protocol";

import { ApiError } from "@/lib/api";
import type {
  AgentMode,
  AgentModel,
  SendAgentMessageInput,
} from "@/lib/validations/session-schema";
import { env } from "@/config/env";
import { renderMcpConfig } from "@/server/agents";
import { findAgentWithProviderById } from "@/server/agents/agent.repository";
import {
  findConversationByIssueId,
  insertMessage as insertChatMessage,
  touchConversation,
} from "@/server/chat/chat.repository";
import { publishChatConversationEvent } from "@/server/chat/chat.events";
import { createAgentIssueComment } from "@/server/comments";
import { listIssueParticipantUserIds } from "@/server/comments/comment.repository";
import { getHostClient } from "@/server/host";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import { refreshIssueAgentSnapshot } from "@/server/issues/issue.service";
import { createNotification } from "@/server/notifications";

import { findSessionById, updateSession } from "../session.repository";

import type {
  IAgentEventBus,
  IAgentEventStore,
  IRunRegistry,
  RunHandle,
} from "./agent.types";
import { extractRunMeta } from "./extract-meta";
import {
  formatAgentFinishComment,
  type RunStatus,
} from "./finish-comment";
import { killProcessGroup } from "./process-killer";
import { runPaths } from "./process-launcher";
import { updateSessionAndPublish } from "./session-state";

export type AgentRunnerDeps = {
  bus: IAgentEventBus;
  store: IAgentEventStore;
  registry: IRunRegistry;
};

type AttachArgs = {
  sessionId: string;
  issueId: string;
  agentId: string | null;
  tmuxName: string;
  ndjsonPath: string;
  errPath: string;
  exitPath: string;
  scriptPath: string;
  promptPath: string;
  mcpConfigPath: string;
  // Bytes already consumed and persisted from the NDJSON file. The
  // tail attaches at this offset so re-attach after a Next.js restart
  // doesn't re-emit events that are already in session_agent_events.
  ndjsonOffset: number;
};

export class AgentRunner {
  constructor(private readonly deps: AgentRunnerDeps) {}

  isRunning(sessionId: string): boolean {
    return this.deps.registry.isRunning(sessionId);
  }

  async cancel(sessionId: string): Promise<void> {
    const handle = this.deps.registry.get(sessionId);
    if (!handle) return;
    await killProcessGroup(handle);
  }

  async start(
    sessionId: string,
    input: SendAgentMessageInput,
  ): Promise<void> {
    const { registry, store } = this.deps;

    const row = await findSessionById(sessionId);
    if (!row) throw ApiError.notFound("Session not found");
    if (!row.worktreePath) {
      throw ApiError.unprocessable("Session has no worktree");
    }
    if (registry.isRunning(sessionId)) {
      throw ApiError.conflict("Agent is already running for this session");
    }

    const issue = await findIssueById(row.issueId);
    if (!issue) throw ApiError.notFound("Issue not found");

    const agent = row.agentId
      ? await findAgentWithProviderById(row.agentId)
      : null;

    const model = (input.model ??
      row.agentModel ??
      "claude-sonnet-4-6") as AgentModel;
    const mode = (input.mode ?? row.agentMode ?? "ask") as AgentMode;

    await updateSessionAndPublish(sessionId, {
      agentModel: model,
      agentMode: mode,
      agentRunStatus: "running",
    });

    // Persist the user message first so the transcript shows it immediately,
    // even if the CLI fails to start.
    await store.append(sessionId, {
      type: "user",
      message: {
        role: "user",
        content: [{ type: "text", text: input.prompt }],
      },
    });

    // If the agent has MCP installed, render the per-run config that the
    // claude CLI will read via --mcp-config. We only build it when the
    // agent has a token + at least one allowed tool — an empty allowlist
    // would advertise zero tools, which is just noise.
    const mcpConfig =
      agent?.mcpToken && (agent?.mcpAllowedTools?.length ?? 0) > 0
        ? renderMcpConfig({ token: agent.mcpToken, baseUrl: env.APP_URL })
        : null;

    let result: AgentLaunchResponse;
    try {
      result = await getHostClient().launchAgent({
        sessionId,
        issueKey: issue.key,
        cwd: row.worktreePath,
        prompt: input.prompt,
        model,
        mode,
        resumeClaudeSessionId: row.agentClaudeSessionId,
        claudeConfigDir: agent?.provider?.claudeConfigDir ?? null,
        mcpConfig,
      });
    } catch (err) {
      await updateSessionAndPublish(sessionId, { agentRunStatus: "failed" });
      await store.append(sessionId, {
        type: "error",
        message: err instanceof Error ? err.message : "Failed to spawn agent",
      });
      throw ApiError.unprocessable("Failed to spawn claude CLI");
    }

    // Persist the tmux session name so the post-restart reconciler can
    // rediscover this run without scanning every tmux session. Reset
    // the NDJSON offset to 0 so a restart of an already-resumed session
    // doesn't try to skip past data the new file no longer contains
    // (the launcher truncates ndjsonPath on each run).
    await updateSession(sessionId, {
      agentTmuxSessionName: result.tmuxName,
      agentNdjsonOffset: 0,
    });

    this.attachToOutput({
      sessionId,
      issueId: row.issueId,
      agentId: row.agentId,
      tmuxName: result.tmuxName,
      ndjsonPath: result.ndjsonPath,
      errPath: result.errPath,
      exitPath: result.exitPath,
      scriptPath: result.scriptPath,
      promptPath: result.promptPath,
      mcpConfigPath: result.mcpConfigPath,
      ndjsonOffset: 0,
    });
  }

  // Subscribes to `host.streamAgentOutput` for the agent's NDJSON +
  // exit chunk and wires each event into the store/bus pipeline. The
  // host (in-process or HTTP) owns the tail-f loop and the
  // exit-sentinel / tmux-liveness poll; this runner only consumes the
  // resulting chunks.
  attachToOutput(args: AttachArgs): void {
    const {
      sessionId,
      issueId,
      agentId,
      tmuxName,
      ndjsonPath,
      errPath,
      exitPath,
      scriptPath,
      promptPath,
      mcpConfigPath,
      ndjsonOffset,
    } = args;
    const { bus, store, registry } = this.deps;

    const abort = new AbortController();
    const handle: RunHandle = { tmuxName, abort, cancelled: false };
    registry.register(sessionId, handle);

    let claudeSessionId: string | undefined;
    let resultText: string | undefined;
    let lastAssistantText: string | undefined;

    void (async () => {
      try {
        for await (const chunk of getHostClient().streamAgentOutput(
          { tmuxName, ndjsonPath, errPath, exitPath, fromOffset: ndjsonOffset },
          abort.signal,
        )) {
          if (chunk.kind === "event") {
            const meta = extractRunMeta(chunk.raw);
            if (
              meta.claudeSessionId &&
              meta.claudeSessionId !== claudeSessionId
            ) {
              claudeSessionId = meta.claudeSessionId;
              // Persist as soon as we know the id so reconnecting clients
              // (and the resume-in-terminal button) can use it before the
              // run completes.
              void updateSession(sessionId, {
                agentClaudeSessionId: claudeSessionId,
              });
            }
            if (meta.assistantText) lastAssistantText = meta.assistantText;
            if (meta.resultText) resultText = meta.resultText;
            // Pass the post-line byte offset so the store advances
            // sessions.agent_ndjson_offset in the same transaction.
            void store.append(sessionId, chunk.raw, chunk.endOffset);
            continue;
          }

          // Exit chunk — finalise the run.
          registry.remove(sessionId);

          const status: RunStatus = handle.cancelled
            ? "cancelled"
            : chunk.exitCode === 0
              ? "succeeded"
              : "failed";

          // Broadcast the synthetic run_status terminal event first, so
          // the Stop-button UI re-enables the input the instant the proc
          // exits. The slow work below (issue-comment write) used to
          // gate this, which left the UI stuck in "running" for seconds
          // after a cancel.
          bus.broadcast(sessionId, {
            id: `run-end-${Date.now()}`,
            seq: -1,
            event: {
              type: "run_status",
              status,
              exitCode: chunk.exitCode,
            },
            createdAt: new Date().toISOString(),
          });

          await this.finalize({
            sessionId,
            issueId,
            agentId,
            status,
            exitCode: chunk.exitCode,
            stderrBuf: chunk.stderr,
            resultText,
            lastAssistantText,
            claudeSessionId,
            cleanupPaths: [
              ndjsonPath,
              errPath,
              exitPath,
              scriptPath,
              promptPath,
              mcpConfigPath,
            ],
          });
          return;
        }
      } catch (err) {
        // The stream errored / aborted before an exit chunk arrived
        // (host disconnect, abort during shutdown, etc.). Persist the
        // error event so the UI sees something, then drop the registry
        // entry — the run may still be alive on the host; the next
        // reconcile pass will pick it back up.
        void store.append(sessionId, {
          type: "error",
          message:
            err instanceof Error ? err.message : "agent stream failed",
        });
        registry.remove(sessionId);
      }
    })();
  }

  private async finalize(args: {
    sessionId: string;
    issueId: string;
    agentId: string | null;
    status: RunStatus;
    exitCode: number | null;
    stderrBuf: string;
    resultText: string | undefined;
    lastAssistantText: string | undefined;
    claudeSessionId: string | undefined;
    cleanupPaths: string[];
  }): Promise<void> {
    const {
      sessionId,
      issueId,
      agentId,
      status,
      exitCode,
      stderrBuf,
      resultText,
      lastAssistantText,
      claudeSessionId,
      cleanupPaths,
    } = args;
    const { store } = this.deps;

    try {
      await updateSessionAndPublish(sessionId, {
        agentRunStatus: status,
        // Clear the issue list's "currently working on" line — the agent
        // is no longer actively driving any todo once the run terminates.
        currentTask: null,
        ...(claudeSessionId ? { agentClaudeSessionId: claudeSessionId } : {}),
      });
    } catch (err) {
      console.error("Failed to update session run status", err);
    }
    if (status !== "succeeded" && stderrBuf.trim()) {
      try {
        await store.append(sessionId, {
          type: "error",
          message: stderrBuf.trim().slice(0, 4096),
        });
      } catch (err) {
        console.error("Failed to persist agent stderr", err);
      }
    }
    const commentBody = formatAgentFinishComment({
      status,
      exitCode,
      stderrBuf,
      resultText,
      lastAssistantText,
    });
    if (commentBody) {
      try {
        await createAgentIssueComment(issueId, agentId, sessionId, commentBody);
        // A successful run that produced a comment is the "ready for review"
        // signal — bump in_progress issues to in_review. We re-read the issue
        // here so a concurrent user edit (e.g. someone manually moved it to
        // "done") wins over the bump.
        if (status === "succeeded") {
          const issue = await findIssueById(issueId);
          if (issue && issue.status === "in_progress") {
            await updateIssueRow(issueId, { status: "in_review" });
            await refreshIssueAgentSnapshot(issueId);
          }
        }
      } catch (err) {
        // Don't fail the run if commenting fails.
        console.error("Failed to post agent-finish comment", err);
      }

      // Mirror the same body into the linked chat conversation so a
      // project-scoped chat shows the agent's reply inline instead of
      // forcing the user to open the issue's comment thread.
      try {
        await mirrorFinishToChat(issueId, commentBody);
      } catch (err) {
        console.error("Failed to mirror agent-finish to chat conversation", err);
      }
    }

    if (status === "succeeded") {
      try {
        await autoCommitIssueChanges(issueId);
      } catch (err) {
        // Auto-commit is best-effort — never fail the run because of it.
        console.error("Auto-commit after agent run failed", err);
      }
    }

    // Surface the run-level status as a notification too. The agent-
    // finish comment (if any) already drives a `comment_created`
    // notification, so for runs that ended without a body (silent
    // success, cancellation) this is the only ping users get. We always
    // emit on succeeded/failed so users see explicit status separate
    // from any chat noise.
    if (status === "succeeded" || status === "failed") {
      void notifyOnSessionFinish({
        issueId,
        sessionId,
        status,
        commentBody,
      }).catch((err) =>
        console.error("Failed to dispatch session-finish notification", err),
      );
    }

    // Best-effort cleanup of the launcher's temp files. Routed through
    // HostClient because the files live on the host side once the
    // launcher port is in place; the host endpoint tolerates missing
    // paths.
    void getHostClient()
      .cleanupAgent({ paths: cleanupPaths })
      .catch(() => {});
  }
}

async function notifyOnSessionFinish(args: {
  issueId: string;
  sessionId: string;
  status: "succeeded" | "failed";
  commentBody: string | null;
}): Promise<void> {
  const { issueId, sessionId, status, commentBody } = args;
  const recipients = await listIssueParticipantUserIds(issueId);
  if (recipients.length === 0) return;
  const issue = await findIssueById(issueId);
  await createNotification({
    type: status === "succeeded" ? "session_succeeded" : "session_failed",
    actorType: "system",
    subjectType: "session",
    subjectId: sessionId,
    projectId: issue?.projectId ?? null,
    payload: {
      issueId,
      issueKey: issue?.key,
      issueTitle: issue?.title,
      sessionId,
      snippet: commentBody ? commentBody.trim().slice(0, 200) : undefined,
    },
    recipientUserIds: recipients,
  });
}

async function mirrorFinishToChat(
  issueId: string,
  body: string,
): Promise<void> {
  const conversation = await findConversationByIssueId(issueId);
  if (!conversation) return;
  const inserted = await insertChatMessage({
    conversationId: conversation.id,
    role: "assistant",
    content: body,
  });
  // Bump the conversation's updatedAt so the sidebar resorts and the
  // preview line picks up the new message.
  await touchConversation(conversation.id);
  // Push the new assistant message to anyone watching this conversation
  // over WS so the mirrored finish comment appears without a refresh.
  publishChatConversationEvent(conversation.id, {
    type: "message.created",
    message: {
      id: inserted.id,
      conversationId: inserted.conversationId,
      role: inserted.role as "user" | "assistant",
      content: inserted.content,
      createdAt: inserted.createdAt.toISOString(),
    },
  });
}

// On successful runs, stage and commit any leftover changes in the
// issue's worktree so the work doesn't sit dirty waiting on a manual
// commit. No-op when the worktree is clean or doesn't exist yet.
async function autoCommitIssueChanges(issueId: string): Promise<void> {
  const host = getHostClient();
  const status = await host.getScmStatus(issueId).catch((err) => {
    console.error("Auto-commit: failed to read scm status", err);
    return null;
  });
  if (!status) return;

  const paths = new Set<string>();
  for (const c of status.staged) paths.add(c.path);
  for (const c of status.unstaged) paths.add(c.path);
  for (const c of status.untracked) paths.add(c.path);
  if (paths.size === 0) return;

  await host.scmStageFiles(issueId, [...paths]);

  const issue = await findIssueById(issueId);
  const subject = issue?.title?.trim() || "agent changes";
  const message = issue?.key
    ? `${issue.key}: ${subject}`
    : subject;
  await host.scmCommit(issueId, message.slice(0, 200));
}

// Re-exported helpers for the reconciler so it can reconstruct paths
// without importing from the launcher directly.
export { runPaths };
