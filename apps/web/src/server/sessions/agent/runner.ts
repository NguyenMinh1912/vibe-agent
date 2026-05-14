import "server-only";

import type { AgentRunResponse } from "@vibe/host-protocol";

import { ApiError } from "@/lib/api";
import { buildAgentPrompt } from "@/lib/sessions/agent-prompt";
import type {
  AgentMode,
  AgentModel,
  SendAgentMessageInput,
} from "@/lib/validations/session-schema";
import { env } from "@/config/env";
import { renderMcpConfig } from "@/server/agents";
import { findAgentWithProviderById } from "@/server/agents/agent.repository";
import { createAgentIssueComment } from "@/server/comments";
import { getHostClient } from "@/server/host";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import { refreshIssueAgentSnapshot } from "@/server/issues/issue.service";
import { findProjectById } from "@/server/projects/project.repository";

import { findSessionById, updateSession } from "../session.repository";
import { publishSessionEvent } from "../session.events";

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
  // Bytes already persisted in session_agent_events. The host's stream
  // tails NDJSON from this offset on (re)attach so a restart doesn't
  // replay events already in Postgres.
  fromOffset: number;
  // Per-run scratch files the host runtime created — passed back here
  // so finalize() can ask the host to clean them up.
  cleanupPaths: string[];
};

export class AgentRunner {
  constructor(private readonly deps: AgentRunnerDeps) {}

  isRunning(sessionId: string): boolean {
    return this.deps.registry.isRunning(sessionId);
  }

  async cancel(sessionId: string): Promise<void> {
    // Cancellation is now host-owned: the host runtime sets its
    // registry's `cancelled` flag and SIGKILLs the tmux pane. The web
    // runner observes the resulting `run_status` chunk (status =
    // "cancelled") through the agent-events stream and finalises
    // accordingly. Local subscription state is removed there too.
    await getHostClient().cancelAgentRun(sessionId);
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
        ? renderMcpConfig({
            token: agent.mcpToken,
            baseUrl: env.VIBE_WEB_URL,
            sessionId,
          })
        : null;

    // Render the agent's optional system prompt with the same variable
    // substitution as the user prompt so it can reference issue/project
    // context. Empty/whitespace → null so the launcher skips the flag.
    let systemPrompt: string | null = null;
    const systemPromptTemplate = agent?.systemPromptTemplate?.trim();
    if (systemPromptTemplate && agent) {
      const project = await findProjectById(issue.projectId);
      const rendered = buildAgentPrompt(systemPromptTemplate, {
        issue_id: issue.id,
        issue_key: issue.key,
        title: issue.title,
        description: issue.description ?? "",
        user_message: input.prompt,
        project_id: issue.projectId,
        project_name: project?.name ?? "",
        agent_id: agent.id,
        agent_name: agent.name,
        agent_model: agent.model,
        agent_execution_mode: agent.executionMode,
      });
      systemPrompt = rendered.length > 0 ? rendered : null;
    }

    let result: AgentRunResponse;
    try {
      result = await getHostClient().runAgent({
        sessionId,
        issueKey: issue.key,
        cwd: row.worktreePath,
        prompt: input.prompt,
        systemPrompt,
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
    // tell the host runtime which tmux belongs to this session. Reset
    // the NDJSON offset to 0 so a re-subscribe of an already-resumed
    // session doesn't try to skip past data the new file no longer
    // contains (the launcher truncates ndjsonPath on each run).
    await updateSession(sessionId, {
      agentTmuxSessionName: result.tmuxName,
      agentNdjsonOffset: 0,
    });

    this.attachToRun({
      sessionId,
      issueId: row.issueId,
      agentId: row.agentId,
      fromOffset: 0,
      cleanupPaths: [
        result.ndjsonPath,
        result.errPath,
        result.exitPath,
        result.scriptPath,
        result.promptPath,
        result.mcpConfigPath,
        result.systemPromptPath,
      ],
    });
  }

  // Subscribes to the host's `agent-events` stream for a single run.
  // The host owns the NDJSON tail, exit-poll, and run-status
  // classification (cancelled / succeeded / failed); this runner is a
  // thin consumer — for each parsed event chunk it persists to
  // session_agent_events + broadcasts on the local bus, and on the
  // single `run_status` chunk at end-of-run it broadcasts a synthetic
  // event to unblock the UI and finalises the side effects (issue
  // comment, status bump, auto-commit).
  attachToRun(args: AttachArgs): void {
    const { sessionId, issueId, agentId, fromOffset, cleanupPaths } = args;
    const { bus, store, registry } = this.deps;

    const abort = new AbortController();
    const handle: RunHandle = { abort };
    registry.register(sessionId, handle);

    // Only used to persist `agentClaudeSessionId` to the DB the moment
    // it shows up in the stream (so the resume-in-terminal button works
    // before the run finishes). The final value is also carried back in
    // the run_status chunk; either source feeds finalize().
    let claudeSessionId: string | undefined;

    void (async () => {
      try {
        for await (const chunk of getHostClient().streamAgentRun(
          { sessionId, fromOffset },
          abort.signal,
        )) {
          if (chunk.kind === "event") {
            const meta = extractRunMeta(chunk.raw);
            if (
              meta.claudeSessionId &&
              meta.claudeSessionId !== claudeSessionId
            ) {
              claudeSessionId = meta.claudeSessionId;
              void updateSession(sessionId, {
                agentClaudeSessionId: claudeSessionId,
              });
            }
            // Pass the post-line byte offset so the store advances
            // sessions.agent_ndjson_offset in the same transaction.
            // eventId comes from the host (Phase D) so the WS path and
            // the outbox-ingest path don't duplicate when both fire.
            void store.append(
              sessionId,
              chunk.raw,
              chunk.endOffset,
              chunk.eventId,
            );
            continue;
          }

          // run_status chunk — host has classified the outcome.
          registry.remove(sessionId);

          const status = chunk.status as RunStatus;

          // Broadcast the synthetic run_status terminal event first, so
          // the Stop-button UI re-enables the input the instant the
          // proc exits. The slow work below (issue-comment write,
          // auto-commit) used to gate this, which left the UI stuck in
          // "running" for seconds after a cancel.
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
            resultText: chunk.resultText ?? undefined,
            lastAssistantText: chunk.lastAssistantText ?? undefined,
            claudeSessionId: chunk.claudeSessionId ?? claudeSessionId,
            cleanupPaths,
          });
          return;
        }
      } catch (err) {
        // The stream errored / aborted before run_status arrived (host
        // disconnect, abort during shutdown, etc.). Persist the error
        // event so the UI sees something, then drop the local handle —
        // the run may still be alive on the host; the next reconcile
        // pass will re-attach.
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
    }

    if (status === "succeeded") {
      try {
        await autoCommitIssueChanges(issueId);
      } catch (err) {
        // Auto-commit is best-effort — never fail the run because of it.
        console.error("Auto-commit after agent run failed", err);
      }
    }

    // Surface the run-level outcome on the session bus so cross-cutting
    // listeners (notifications, analytics, etc.) can react. We only emit
    // for terminal statuses — `cancelled` is a user action, not a result
    // worth pinging anyone for. Subscribers decide whether/how to act.
    if (status === "succeeded" || status === "failed") {
      try {
        publishSessionEvent(issueId, {
          type: "session.run_finished",
          sessionId,
          issueId,
          status,
          commentBody,
        });
      } catch (err) {
        console.error("Failed to publish session.run_finished", err);
      }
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
