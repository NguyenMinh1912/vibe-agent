import "server-only";

import { ApiError } from "@/lib/api";
import {
  buildAgentPrompt,
  buildIssueDocsSystemBlock,
} from "@/lib/sessions/agent-prompt";
import { createLogger } from "@/server/log";
import type {
  AgentMode,
  AgentModel,
  SendAgentMessageInput,
} from "@/lib/validations/session-schema";
import { env } from "@/config/env";
import { renderMcpConfig, resolveTeamRoster } from "@/server/agents";
import { findAgentWithProviderById } from "@/server/agents/agent.repository";
import { createAgentIssueComment } from "@/server/comments";
import { listDocuments } from "@/server/documents";
import { getHostClient, getHostClientForSession } from "@/server/host";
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
import { autoCommitIssueChanges } from "./auto-commit";
import { formatCliInput } from "./cli-input";
import { extractRunMeta } from "./extract-meta";
import {
  formatAgentFinishComment,
  type RunStatus,
} from "./finish-comment";
import { updateSessionAndPublish } from "./session-state";

const log = createLogger("agent-runner");

// Gap between typing a cli follow-up prompt into the `claude` TUI and sending
// the submit CR. The TUI (Ink/React) needs a beat to ingest the text and exit
// bracketed-paste mode; without it the CR is sometimes swallowed as a newline
// and the message never submits (VIBE-325).
const CLI_SUBMIT_DELAY_MS = 100;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Run-finalisation has half a dozen best-effort side effects (status
// bump, stderr persist, issue comment, auto-commit, downstream event
// publish). None of them should kill the run if they fail, but each
// failure deserves a structured log line with the same session/issue
// context so a single grep tells the operator which step blew up.
async function finalizeStep(
  step: string,
  ctx: Record<string, unknown>,
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    log.error("finalize step failed", err, { ...ctx, step });
  }
}

export type AgentRunnerDeps = {
  bus: IAgentEventBus;
  store: IAgentEventStore;
  registry: IRunRegistry;
};

type AttachArgs = {
  sessionId: string;
  issueId: string;
  agentId: string | null;
  // Synthetic monotonic counter, not bytes — the SDK runner advances
  // it per persisted message. Always 0 on a fresh run; non-zero only
  // on the now-defunct CLI reattach path (kept for now to keep the
  // existing store.append signature unchanged).
  fromOffset: number;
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

    // CLI-runtime sessions ARE the interactive `claude` TUI running as the
    // PTY — a follow-up message is delivered by typing it into that PTY's
    // stdin, not by spawning a headless `runAgent` run (the SDK path below).
    // The transcript tailer (cli-transcript.ts) reconstructs the user +
    // assistant events and finalises the turn, so we don't append here.
    if (row.agentRuntime === "cli") {
      await this.sendCliMessage(sessionId, row.processName, input.prompt);
      return;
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

    // Build the agent's system prompt: the rendered template (if any), the
    // live team roster so the agent knows its teammates, and an
    // auto-injected index of the issue's knowledge docs so the agent knows
    // which context exists and can read it via `get_issue_doc`. The user
    // prompt is left untouched. Empty/whitespace → null so the launcher skips
    // the `--append-system-prompt` flag.
    let systemPrompt: string | null = null;
    if (agent) {
      const systemPromptTemplate = agent.systemPromptTemplate?.trim();
      let rendered = "";
      if (systemPromptTemplate) {
        const project = await findProjectById(issue.projectId);
        rendered = buildAgentPrompt(systemPromptTemplate, {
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
      }
      const [teamRoster, issueDocs] = await Promise.all([
        resolveTeamRoster(agent.id),
        listDocuments({ linkEntity: "issue", linkId: issue.id }),
      ]);
      const combined = [
        rendered,
        teamRoster,
        buildIssueDocsSystemBlock(issueDocs),
      ]
        .filter((s) => s.length > 0)
        .join("\n\n");
      systemPrompt = combined.length > 0 ? combined : null;
    }

    try {
      await getHostClient().runAgent({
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
      log.error("failed to spawn agent", err, {
        sessionId,
        issueId: row.issueId,
        agentId: row.agentId,
      });
      await updateSessionAndPublish(sessionId, { agentRunStatus: "failed" });
      await store.append(sessionId, {
        type: "error",
        message: err instanceof Error ? err.message : "Failed to spawn agent",
      });
      throw ApiError.unprocessable("Failed to start agent", undefined, {
        cause: err,
      });
    }

    this.attachToRun({
      sessionId,
      issueId: row.issueId,
      agentId: row.agentId,
      fromOffset: 0,
    });
  }

  // Delivers a follow-up message to a cli-runtime session by typing it into
  // the interactive `claude` TUI's PTY stdin. We mark the session "running"
  // (so the UI shows busy and the mention "is running" gate holds until the
  // turn ends) and route the write through the host that OWNS the PTY — the
  // ambient host would be wrong for a session bound to a paired host. The
  // user + assistant events and turn-end finalisation are reconstructed by
  // the transcript tailer, so there's nothing to append or attach here.
  private async sendCliMessage(
    sessionId: string,
    processName: string | null,
    prompt: string,
  ): Promise<void> {
    if (!processName) {
      throw ApiError.unprocessable("Session is not running");
    }
    await updateSessionAndPublish(sessionId, { agentRunStatus: "running" });
    const host = await getHostClientForSession(sessionId);
    // Type the prompt, let the TUI settle, then submit with a separate write.
    // Bundling the body and the CR into one write makes the TUI intermittently
    // treat the CR as a literal newline — the message stays in the input
    // unsent (VIBE-325).
    const { text, submit } = formatCliInput(prompt);
    await host.processWrite(processName, text);
    await delay(CLI_SUBMIT_DELAY_MS);
    await host.processWrite(processName, submit);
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
    const { sessionId, issueId, agentId, fromOffset } = args;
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
            // `eventId` comes from the host (Phase D) so the WS path and
            // the outbox-ingest path don't duplicate when both fire.
            // `chunk.endOffset` was a byte offset under the legacy NDJSON
            // path; the SDK runtime emits a synthetic monotonic counter
            // that's only used for the wire seq, so we ignore it here.
            void store.append(sessionId, chunk.raw, chunk.eventId);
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
          });
          return;
        }
      } catch (err) {
        // The stream errored / aborted before run_status arrived (host
        // disconnect, abort during shutdown, etc.). Persist the error
        // event so the UI sees something, then drop the local handle —
        // the run may still be alive on the host; the next reconcile
        // pass will re-attach.
        log.error("agent stream failed", err, {
          sessionId,
          issueId,
          agentId,
        });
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
    const ctx = { sessionId, issueId, agentId, status };

    await finalizeStep("update-status", ctx, () =>
      updateSessionAndPublish(sessionId, {
        agentRunStatus: status,
        // Clear the issue list's "currently working on" line — the agent
        // is no longer actively driving any todo once the run terminates.
        currentTask: null,
        ...(claudeSessionId ? { agentClaudeSessionId: claudeSessionId } : {}),
      }),
    );

    if (status !== "succeeded" && stderrBuf.trim()) {
      await finalizeStep("persist-stderr", ctx, () =>
        store.append(sessionId, {
          type: "error",
          message: stderrBuf.trim().slice(0, 4096),
        }),
      );
    }

    const commentBody = formatAgentFinishComment({
      status,
      exitCode,
      stderrBuf,
      resultText,
      lastAssistantText,
    });
    if (commentBody) {
      // Don't fail the run if commenting fails.
      await finalizeStep("post-finish-comment", ctx, async () => {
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
      });
    }

    if (status === "succeeded") {
      // Auto-commit is best-effort — never fail the run because of it.
      // The worktree lives on the session's host (not necessarily the
      // ambient one), so resolve that host explicitly.
      await finalizeStep("auto-commit", ctx, async () =>
        autoCommitIssueChanges(
          issueId,
          await getHostClientForSession(sessionId),
        ),
      );
    }

    // Surface the run-level outcome on the session bus so cross-cutting
    // listeners (notifications, analytics, etc.) can react. We only emit
    // for terminal statuses — `cancelled` is a user action, not a result
    // worth pinging anyone for. Subscribers decide whether/how to act.
    if (status === "succeeded" || status === "failed") {
      await finalizeStep("publish-run-finished", ctx, async () => {
        publishSessionEvent(issueId, {
          type: "session.run_finished",
          sessionId,
          issueId,
          status,
          commentBody,
        });
      });
    }
  }
}

