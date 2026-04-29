import "server-only";

import type { ChildProcess } from "node:child_process";

import { ApiError } from "@/lib/api";
import type {
  AgentMode,
  AgentModel,
  SendAgentMessageInput,
} from "@/lib/validations/session-schema";
import { findAgentWithProviderById } from "@/server/agents/agent.repository";
import { createAgentIssueComment } from "@/server/comments";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";

import { findSessionById, updateSession } from "../session.repository";

import type {
  IAgentEventBus,
  IAgentEventStore,
  IRunRegistry,
  RunHandle,
} from "./agent.types";
import {
  formatAgentFinishComment,
  type RunStatus,
} from "./finish-comment";
import { killProcessGroup } from "./process-killer";
import { ProcessLauncher } from "./process-launcher";
import { updateSessionAndPublish } from "./session-state";
import { NdjsonStreamParser } from "./stream-parser";

export type AgentRunnerDeps = {
  bus: IAgentEventBus;
  store: IAgentEventStore;
  registry: IRunRegistry;
  launcher: ProcessLauncher;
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
    const { registry, store, launcher } = this.deps;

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

    let proc: ChildProcess;
    try {
      proc = launcher.launch({
        cwd: row.worktreePath,
        prompt: input.prompt,
        model,
        mode,
        resumeClaudeSessionId: row.agentClaudeSessionId,
        claudeConfigDir: agent?.provider?.claudeConfigDir ?? null,
      });
    } catch (err) {
      await updateSessionAndPublish(sessionId, { agentRunStatus: "failed" });
      await store.append(sessionId, {
        type: "error",
        message: err instanceof Error ? err.message : "Failed to spawn agent",
      });
      throw ApiError.unprocessable("Failed to spawn claude CLI");
    }

    const handle: RunHandle = { proc, cancelled: false };
    registry.register(sessionId, handle);

    this.wireProcess({
      sessionId,
      issueId: row.issueId,
      agentId: row.agentId,
      handle,
    });
  }

  private wireProcess(args: {
    sessionId: string;
    issueId: string;
    agentId: string | null;
    handle: RunHandle;
  }): void {
    const { sessionId, issueId, agentId, handle } = args;
    const { bus, store, registry } = this.deps;
    const proc = handle.proc;
    const parser = new NdjsonStreamParser();

    let stderrBuf = "";
    let claudeSessionId: string | undefined;
    let resultText: string | undefined;
    let lastAssistantText: string | undefined;

    proc.stdout?.setEncoding("utf8");
    proc.stdout?.on("data", (chunk: string) => {
      for (const event of parser.feed(chunk)) {
        if (event.claudeSessionId && event.claudeSessionId !== claudeSessionId) {
          claudeSessionId = event.claudeSessionId;
          // Persist as soon as we know the id so reconnecting clients
          // (and the resume-in-terminal button) can use it before the
          // run completes.
          void updateSession(sessionId, { agentClaudeSessionId: claudeSessionId });
        }
        if (event.assistantText) lastAssistantText = event.assistantText;
        if (event.resultText) resultText = event.resultText;
        void store.append(sessionId, event.raw);
      }
    });

    proc.stderr?.setEncoding("utf8");
    proc.stderr?.on("data", (chunk: string) => {
      stderrBuf += chunk;
    });

    proc.on("error", (err) => {
      void store.append(sessionId, { type: "error", message: err.message });
    });

    proc.on("close", (code) => {
      registry.remove(sessionId);
      const status: RunStatus = handle.cancelled
        ? "cancelled"
        : code === 0
          ? "succeeded"
          : "failed";
      // Broadcast the synthetic run_status terminal event first, so the
      // Stop-button UI re-enables the input the instant the proc exits.
      // The slow work below (issue-comment write) used to gate this, which
      // left the UI stuck in "running" for seconds after a cancel.
      bus.broadcast(sessionId, {
        id: `run-end-${Date.now()}`,
        seq: -1,
        event: {
          type: "run_status",
          status,
          exitCode: code,
        },
        createdAt: new Date().toISOString(),
      });
      void this.finalize({
        sessionId,
        issueId,
        agentId,
        status,
        exitCode: code,
        stderrBuf,
        resultText,
        lastAssistantText,
        claudeSessionId,
      });
    });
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
    } = args;
    const { store } = this.deps;

    try {
      await updateSessionAndPublish(sessionId, {
        agentRunStatus: status,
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
    if (!commentBody) return;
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
        }
      }
    } catch (err) {
      // Don't fail the run if commenting fails.
      console.error("Failed to post agent-finish comment", err);
    }
  }
}
