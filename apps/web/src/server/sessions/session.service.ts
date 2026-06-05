import "server-only";

import { randomUUID } from "node:crypto";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import type { AgentRuntimeId } from "@vibe/host-protocol";
import type { AgentRuntime } from "@/lib/validations/agent-schema";
import type { AiProvider } from "@/lib/db/schema/ai-providers";
import type { CliLaunch } from "@vibe/cli-agents";
import { getCliAdapter } from "@vibe/cli-agents";

import { ApiError } from "@/lib/api";
import type {
  CreateSessionInput,
  SessionDTO,
  SessionKind,
  SessionWithIssueDTO,
} from "@/lib/validations/session-schema";
import { renderMcpConfig, resolveTeamRoster } from "@/server/agents";
import { findAgentWithProviderById } from "@/server/agents/agent.repository";
import {
  currentHostId,
  getHostClient,
  getHostClientForSession,
} from "@/server/host";
import { env } from "@/config/env";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import { refreshIssueAgentSnapshot } from "@/server/issues/issue.service";
import { findProjectById } from "@/server/projects/project.repository";

import type { Session } from "@/lib/db/schema/sessions";

import { listDocuments } from "@/server/documents";

import { cancelAgentRun, persistAndBroadcast, sendAgentMessage } from "./agent";
import {
  buildAgentPrompt,
  buildIssueDocsSystemBlock,
  buildOpeningAgentPrompt,
  executionModeToAgentMode,
} from "./agent-prompt";
import { toSessionDTO } from "./session.dto";
import { publishSessionEvent } from "./session.events";
import {
  deleteSession as deleteSessionRow,
  findPreviewSessionByIssue,
  findSessionById,
  insertSession,
  listAllSessions as listAllRows,
  listSessionsByIssue as listRows,
  updateSession,
} from "./session.repository";
import { logPath, startSessionProcess } from "./session.paths";
import {
  ensureIssueWorktree,
  issueBranchName,
  issueWorktreePath,
} from "./worktree";

// Sessions start as a plain interactive login shell in the worktree. The
// headless agent runs out-of-band; the terminal tab is for the user to drop
// into a shell or manually resume the headless claude session via
// `claude --resume <id>` if they want.
const SHELL_COMMAND = 'exec "${SHELL:-bash}" -l';

// The provider's base config home for a runtime: claude reads CLAUDE_CONFIG_DIR
// (claudeConfigDir), codex reads CODEX_HOME (codexHome). Null falls back to the
// CLI's default (~/.claude / ~/.codex).
function providerConfigDir(
  runtime: AgentRuntime,
  provider: AiProvider | null | undefined,
): string | null {
  if (!provider) return null;
  return runtime === "codex"
    ? (provider.codexHome ?? null)
    : (provider.claudeConfigDir ?? null);
}

// Stable, per-session config home for adapters that need an isolated one
// (codex CODEX_HOME). Deterministic from the session id so a later resume
// recomputes the same path. claude ignores it.
function cliStateDir(sessionId: string): string {
  return join(homedir(), ".vibe-agent", "codex-home", sessionId);
}

// Execute an adapter launch spec's filesystem side effects before launch:
// seed an isolated config home (copy auth/config out of the base dir) and
// write any adapter-provided files. Best-effort copies; missing source files
// are skipped. Runs on the web fs, so it only applies to in-process hosts.
async function applyLaunchSeed(launch: CliLaunch): Promise<void> {
  if (launch.seed) {
    await mkdir(launch.seed.homeDir, { recursive: true });
    await Promise.all(
      launch.seed.copy.map((name) =>
        copyFile(
          join(launch.seed!.baseDir, name),
          join(launch.seed!.homeDir, name),
        ).catch(() => undefined),
      ),
    );
  }
  for (const file of launch.files ?? []) {
    await mkdir(dirname(file.path), { recursive: true });
    await writeFile(file.path, file.content, "utf8");
  }
}

export async function listSessionsByIssue(
  issueId: string,
): Promise<SessionDTO[]> {
  const rows = await listRows(issueId);
  return rows.map(({ session, agentName, agentIcon }) =>
    toSessionDTO(session, { name: agentName, icon: agentIcon }),
  );
}

export async function listAllSessions(): Promise<SessionWithIssueDTO[]> {
  const rows = await listAllRows();
  return rows.map(({ session, issueTitle, issueStatus, issueProjectId }) => ({
    ...toSessionDTO(session),
    issueTitle,
    issueStatus,
    issueProjectId,
  }));
}

export async function getSessionById(id: string): Promise<SessionDTO> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");
  return toSessionDTO(row);
}

export async function startSession(
  input: CreateSessionInput & {
    promptTemplateOverride?: string;
    userMessage?: string;
  },
): Promise<SessionDTO> {
  const kind: SessionKind = input.kind ?? "agent";
  if (kind === "preview") {
    return startOrRestartPreviewSession(input.issueId);
  }

  const issue = await findIssueById(input.issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  // Stamp the host the session is bound to at creation time so every
  // later operation on it (cancel, stop, sendInput, agent events,
  // resume-terminal, comment reply forwarding) can route back to that
  // same machine — switching `users.active_host_id` does NOT migrate a
  // running session. `currentHostId()` is set by the route's
  // `withHostContext` wrapper and is null on the legacy in-process path.
  const ambientHostId = currentHostId();
  const created = await insertSession({
    issueId: issue.id,
    kind,
    status: "pending",
    hostId: ambientHostId ?? null,
  });

  // All sessions for an issue share a single worktree + branch.
  const worktreePath = issueWorktreePath(project.repoPath, issue.key);
  const branchName = issueBranchName(issue.key);
  const host = getHostClient();

  // Resolve the agent (if any) up front — its runtime decides whether the
  // session's PTY runs a plain shell (with a headless SDK run fired
  // out-of-band) or the interactive `claude` CLI directly.
  const agent = input.agentId
    ? await findAgentWithProviderById(input.agentId)
    : null;

  // The opening prompt, shared by both runtimes (sent to the SDK run, or
  // handed to the CLI as its first turn). Empty when there's no agent.
  const agentPrompt = agent
    ? buildOpeningAgentPrompt(
        input.promptTemplateOverride ?? agent.promptTemplate,
        {
          issue_id: issue.id,
          issue_key: issue.key,
          title: issue.title,
          description: issue.description ?? "",
          user_message: input.userMessage ?? "",
          project_id: project.id,
          project_name: project.name,
          agent_id: agent.id,
          agent_name: agent.name,
          agent_model: agent.model,
          agent_execution_mode: agent.executionMode,
        },
      )
    : "";

  // Pick the PTY command. An interactive-CLI agent (claude/codex/…) runs its
  // TUI directly; every other session gets a login shell. The adapter for the
  // agent's runtime shapes the launch; a null adapter means the headless SDK
  // (or no agent), which keeps the plain shell.
  const cliAdapter = agent ? getCliAdapter(agent.runtime) : undefined;
  let command = SHELL_COMMAND;
  let launchEnv: Record<string, string> | undefined;
  let cliClaudeSessionId: string | undefined;
  let cliTailRuntime: AgentRuntimeId | undefined;
  let cliStateDirPath: string | undefined;
  let cliConfigDir: string | null = null;
  if (agent && cliAdapter) {
    // Codex seeds an isolated CODEX_HOME on the local fs; that only works when
    // the web process owns the PTY. Paired-host codex is not yet supported.
    if (cliAdapter.id === "codex" && ambientHostId) {
      await updateSession(created.id, { status: "stopped" });
      throw ApiError.unprocessable(
        "Codex agents require the in-process host for now (paired-host codex is not yet supported).",
      );
    }
    // System prompt = rendered template (if any) + an auto-injected index of
    // the issue's knowledge docs so the agent knows what context exists. The
    // user prompt (agentPrompt) is left untouched.
    const systemPromptTemplate = agent.systemPromptTemplate?.trim();
    const renderedSystemPrompt = systemPromptTemplate
      ? buildAgentPrompt(systemPromptTemplate, {
          issue_id: issue.id,
          issue_key: issue.key,
          title: issue.title,
          description: issue.description ?? "",
          user_message: input.userMessage ?? "",
          project_id: project.id,
          project_name: project.name,
          agent_id: agent.id,
          agent_name: agent.name,
          agent_model: agent.model,
          agent_execution_mode: agent.executionMode,
        })
      : "";
    const [teamRoster, issueDocs] = await Promise.all([
      resolveTeamRoster(agent.id),
      listDocuments({ linkEntity: "issue", linkId: issue.id }),
    ]);
    const combinedSystemPrompt = [
      renderedSystemPrompt,
      teamRoster,
      buildIssueDocsSystemBlock(issueDocs),
    ]
      .filter((s) => s.length > 0)
      .join("\n\n");
    const systemPrompt =
      combinedSystemPrompt.length > 0 ? combinedSystemPrompt : null;
    const mcpInstalled = !!agent.mcpToken && agent.mcpAllowedTools.length > 0;
    const mcpConfig = mcpInstalled
      ? renderMcpConfig({
          token: agent.mcpToken!,
          baseUrl: env.VIBE_WEB_URL,
          sessionId: created.id,
        })
      : null;
    cliConfigDir = providerConfigDir(agent.runtime, agent.provider);
    cliStateDirPath = cliStateDir(created.id);
    const launch = cliAdapter.buildLaunch({
      sessionId: randomUUID(),
      stateDir: cliStateDirPath,
      model: agent.model,
      executionMode: agent.executionMode,
      cliPermissionMode: agent.cliPermissionMode ?? null,
      prompt: agentPrompt,
      systemPrompt,
      mcpToken: mcpInstalled ? agent.mcpToken : null,
      mcpUrl: mcpConfig?.mcpServers.vibe.url ?? null,
      mcpConfig,
      configDir: cliConfigDir,
    });
    await applyLaunchSeed(launch);
    command = launch.command;
    launchEnv = launch.env;
    cliClaudeSessionId = launch.agentSessionId ?? undefined;
    cliTailRuntime = cliAdapter.id;
  }

  let name: string;
  try {
    await ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
      baseBranch: project.worktreeBaseBranch ?? undefined,
    });
    name = await startSessionProcess(host, {
      issueKey: issue.key,
      sessionId: created.id,
      cwd: worktreePath,
      command,
      env: launchEnv,
    });
  } catch (err) {
    // Worktree is shared across sessions for this issue — leave it intact.
    await updateSession(created.id, { status: "stopped" });
    throw err;
  }

  const updated = await updateSession(created.id, {
    worktreePath,
    branchName,
    processName: name,
    status: "running",
    // Snapshot the agent's runtime + model/mode onto the session so a later
    // edit to the agent can't change how an already-running session behaves.
    ...(agent
      ? {
          agentId: agent.id,
          agentRuntime: agent.runtime,
          agentModel: agent.model,
          agentMode: executionModeToAgentMode(agent.executionMode),
        }
      : {}),
    // For CLI sessions, persist the pinned agent session id (when the CLI
    // pins one — claude's `--session-id`) so resume-in-terminal and
    // transcript discovery can find it. Mark any interactive-CLI run
    // "running" — the watcher below flips it to succeeded when the first
    // turn ends.
    ...(cliClaudeSessionId
      ? { agentClaudeSessionId: cliClaudeSessionId }
      : {}),
    ...(cliTailRuntime ? { agentRunStatus: "running" as const } : {}),
  });
  if (!updated) throw ApiError.internal("Failed to finalize session");

  // Reconstruct the agent-event stream for CLI sessions by tailing claude's
  // transcript. Routed through the host client so it runs wherever the PTY
  // lives: in-process the web tails locally and finalises inline; on a
  // paired host the host tails and ships events through the agent-events
  // outbox, with finalisation happening in the web ingest path.
  if (cliTailRuntime) {
    try {
      await host.startCliTranscriptTail({
        sessionId: created.id,
        runtime: cliTailRuntime,
        agentSessionId: cliClaudeSessionId ?? null,
        cwd: worktreePath,
        stateDir: cliStateDirPath ?? null,
        configDir: cliConfigDir,
      });
    } catch (err) {
      // Tailing is best-effort observability — never fail session creation
      // because the transcript watcher couldn't start.
      await persistAndBroadcast(created.id, {
        type: "error",
        message:
          err instanceof Error
            ? `Failed to start transcript tail: ${err.message}`
            : "Failed to start transcript tail",
      });
    }
  }

  if (agent) {
    // Failures here don't fail the session creation — the row already has a
    // worktree and a terminal; we just surface the error as an agent event.
    try {
      // SDK agents fire the first headless run out-of-band. CLI agents are
      // already running `claude` with the prompt in their PTY, so there's
      // nothing more to dispatch.
      if (agent.runtime === "sdk") {
        await sendAgentMessage(created.id, {
          prompt: agentPrompt,
          model: agent.model,
          mode: executionModeToAgentMode(agent.executionMode),
        });
      }
      // Picking an agent flips a fresh backlog issue into "in_progress".
      // Other statuses are user-driven, so we leave them alone.
      if (issue.status === "backlog") {
        await updateIssueRow(issue.id, { status: "in_progress" });
        await refreshIssueAgentSnapshot(issue.id);
      }
      const reread = await findSessionById(created.id);
      if (reread) {
        // Pass the agent's display fields so the streamed event (and the
        // live terminal card it drives) shows the right avatar/name without
        // waiting for a full session-list refetch.
        const dto = toSessionDTO(reread, {
          name: agent.name,
          icon: agent.icon,
        });
        publishSessionEvent(issue.id, {
          type: "session.created",
          session: dto,
        });
        return dto;
      }
    } catch (err) {
      await persistAndBroadcast(created.id, {
        type: "error",
        message: err instanceof Error ? err.message : "Failed to start agent",
      });
    }
  }

  const dto = toSessionDTO(
    updated,
    agent ? { name: agent.name, icon: agent.icon } : null,
  );
  publishSessionEvent(issue.id, { type: "session.created", session: dto });
  return dto;
}

// Each issue has at most one preview session row that lives across runs:
// stopping kills the underlying process but keeps the row + worktree, so
// a later "run preview" reuses the same session, branch, and checkout
// instead of piling up new ones.
export async function startOrRestartPreviewSession(
  issueId: string,
): Promise<SessionDTO> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const script = project.previewScript?.trim();
  if (!script) {
    throw ApiError.unprocessable("Project has no preview script configured");
  }

  // ProcessHost passes this string to `/bin/sh -c`, which expands
  // `${SHELL:-bash}` and then runs the user's login shell with -lc so
  // PATH/nvm/asdf are set up. After the script exits we drop back to an
  // interactive login shell so the user can see the exit code and
  // re-run.
  const escaped = `${script}; exec "$SHELL" -l`.replace(/'/g, `'\\''`);
  const command = `exec "\${SHELL:-bash}" -lc '${escaped.replace(/'/g, "'\\''")}'`;

  const existing = await findPreviewSessionByIssue(issueId);
  // Same rationale as `startSession`: stamp the host this preview is
  // bound to so stop/restart route to the right machine. A restart
  // of an existing preview keeps the original host_id even if the
  // user has since switched their active host.
  const ambientHostId = currentHostId();
  const sessionRow =
    existing ??
    (await insertSession({
      issueId: issue.id,
      kind: "preview",
      status: "pending",
      hostId: ambientHostId ?? null,
    }));

  // All sessions for an issue (including preview) share one worktree.
  const worktreePath = issueWorktreePath(project.repoPath, issue.key);
  const branchName = issueBranchName(issue.key);

  // Always tear down any prior process for this session before
  // re-bootstrapping, to avoid attaching a stale handle.
  const host = getHostClient();
  if (sessionRow.processName) {
    await host.processKill(sessionRow.processName);
  }

  let name: string;
  try {
    await ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
      baseBranch: project.worktreeBaseBranch ?? undefined,
    });
    name = await startSessionProcess(host, {
      issueKey: issue.key,
      sessionId: sessionRow.id,
      cwd: worktreePath,
      command,
    });
  } catch (err) {
    // Worktree is shared across this issue's sessions — never remove it here.
    await updateSession(sessionRow.id, { status: "stopped" });
    throw err;
  }

  const updated = await updateSession(sessionRow.id, {
    worktreePath,
    branchName,
    processName: name,
    status: "running",
  });
  if (!updated) throw ApiError.internal("Failed to finalize session");
  const dto = toSessionDTO(updated);
  publishSessionEvent(issueId, {
    type: existing ? "session.updated" : "session.created",
    session: dto,
  });
  return dto;
}

export async function findPreviewSession(
  issueId: string,
): Promise<SessionDTO | null> {
  const row = await findPreviewSessionByIssue(issueId);
  return row ? toSessionDTO(row) : null;
}

export async function findActivePreviewSession(
  issueId: string,
): Promise<SessionDTO | null> {
  const row = await findPreviewSessionByIssue(issueId);
  return row && row.status === "running" ? toSessionDTO(row) : null;
}

// Stops the preview session's underlying process but keeps the row and
// worktree so it can be restarted later from the same checkout.
export async function stopPreviewSession(
  issueId: string,
): Promise<SessionDTO | null> {
  const row = await findPreviewSessionByIssue(issueId);
  if (!row) return null;
  if (row.processName) {
    await getHostClient().processKill(row.processName);
  }
  const updated = await updateSession(row.id, { status: "stopped" });
  const dto = toSessionDTO(updated ?? row);
  publishSessionEvent(issueId, { type: "session.updated", session: dto });
  return dto;
}

export async function stopSession(id: string): Promise<SessionDTO> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");

  // The headless agent runs in its own SDK runtime, separate from the
  // terminal's ProcessHost handle. Without cancelling it here, killing
  // the terminal process below leaves the agent run alive and the UI
  // stuck with agentRunStatus="running", which keeps the Send button
  // disabled. cancelAgentRun is a no-op when no run is registered for
  // this session, so it's safe to always call.
  await cancelAgentRun(id);

  // CLI sessions reconstruct events by tailing claude's transcript; stop
  // that poller (on whichever host owns the PTY) so it doesn't keep
  // reading after the PTY is gone. No-op for non-CLI sessions / hosts
  // with no tailer registered.
  await (await getHostClientForSession(id))
    .stopCliTranscriptTail(id)
    .catch(() => undefined);

  if (row.processName) {
    await getHostClient().processKill(row.processName);
  }
  // The worktree is shared across all sessions for this issue, so stopping a
  // single session must not remove it. Worktrees are torn down when the
  // owning issue is deleted.

  const updated = await updateSession(id, { status: "stopped" });
  const dto = toSessionDTO(updated ?? row);
  publishSessionEvent(row.issueId, { type: "session.updated", session: dto });
  return dto;
}

export async function deleteSession(id: string): Promise<void> {
  const row = await findSessionById(id);
  await stopSession(id).catch(() => undefined);
  const ok = await deleteSessionRow(id);
  if (!ok) throw ApiError.notFound("Session not found");
  if (row) {
    publishSessionEvent(row.issueId, {
      type: "session.deleted",
      sessionId: id,
    });
  }
}

// --- Auto-resume a session's PTY after the owning process restarted -------
// (VIBE-318). The interactive `claude` PTY (and the plain-shell terminal for
// SDK sessions) is a child of whatever process owns the runtime; an
// in-process (`apps/web`) restart kills it while the DB row still says
// "running", leaving the reconnecting browser staring at a dead terminal.
// When the browser reconnects we detect the missing handle and transparently
// relaunch — resuming the claude conversation by id so the user keeps context.

// Coalesce concurrent relaunches: a reconnect fires `streamSessionOutput` and
// (on the first keystroke/resize) `sendInput`/`resizeSession` almost at once,
// and a double `processStart` would spawn two PTYs under two handle names.
const relaunchInFlight = new Map<string, Promise<Session>>();

async function ensureSessionProcessAlive(row: Session): Promise<Session> {
  if (row.status !== "running" || !row.processName) return row;
  // Paired-host sessions: the host process owns the PTY and survives a web
  // restart, so never relaunch from here. A momentarily-unreachable host
  // surfaces its own error through processHas/processWrite.
  if (row.hostId) return row;

  let alive: boolean;
  try {
    alive = await getHostClient().processHas(row.processName);
  } catch {
    // Couldn't determine liveness — don't risk spawning a duplicate.
    return row;
  }
  if (alive) return row;

  const pending = relaunchInFlight.get(row.id);
  if (pending) return pending;
  const p = relaunchSessionProcess(row).finally(() => {
    relaunchInFlight.delete(row.id);
  });
  relaunchInFlight.set(row.id, p);
  return p;
}

async function relaunchSessionProcess(row: Session): Promise<Session> {
  if (!row.worktreePath) {
    // No checkout to relaunch into — nothing we can safely revive.
    const stopped = await updateSession(row.id, { status: "stopped" });
    if (stopped) {
      publishSessionEvent(row.issueId, {
        type: "session.updated",
        session: toSessionDTO(stopped),
      });
    }
    throw ApiError.unprocessable(
      "Session process is gone and cannot be resumed (no worktree)",
    );
  }

  const issue = await findIssueById(row.issueId);
  if (!issue) throw ApiError.notFound("Issue not found");

  const agent = row.agentId
    ? await findAgentWithProviderById(row.agentId)
    : null;
  const configDir = providerConfigDir(
    row.agentRuntime as AgentRuntime,
    agent?.provider ?? null,
  );
  const stateDir = cliStateDir(row.id);

  // Interactive-CLI sessions resume the conversation by id (restoring
  // context); anything else comes back as a plain interactive login shell.
  const cliAdapter = getCliAdapter(row.agentRuntime);
  const agentSessionId = cliAdapter ? row.agentClaudeSessionId : null;
  const launch =
    cliAdapter && agentSessionId
      ? cliAdapter.buildResume({ agentSessionId, stateDir, configDir })
      : null;
  const command = launch?.command ?? SHELL_COMMAND;

  const host = getHostClient();
  const name = await startSessionProcess(host, {
    issueKey: issue.key,
    sessionId: row.id,
    cwd: row.worktreePath,
    command,
    env: launch?.env,
  });

  const updated = await updateSession(row.id, {
    processName: name,
    status: "running",
  });
  if (!updated) throw ApiError.internal("Failed to relaunch session process");

  // Resume the transcript tail so CLI agent-event reconstruction continues.
  if (cliAdapter && agentSessionId) {
    try {
      await host.startCliTranscriptTail({
        sessionId: row.id,
        runtime: cliAdapter.id,
        agentSessionId,
        cwd: row.worktreePath,
        stateDir,
        configDir,
      });
    } catch {
      // Best-effort observability; never fail the relaunch over it.
    }
  }

  publishSessionEvent(row.issueId, {
    type: "session.updated",
    session: toSessionDTO(
      updated,
      agent ? { name: agent.name, icon: agent.icon } : null,
    ),
  });
  return updated;
}

export async function sendInput(id: string, data: string): Promise<void> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.processName) {
    throw ApiError.unprocessable("Session is not running");
  }
  const live = await ensureSessionProcessAlive(row);
  if (!live.processName) {
    throw ApiError.unprocessable("Session is not running");
  }
  await getHostClient().processWrite(live.processName, data);
}

export async function resizeSession(
  id: string,
  cols: number,
  rows: number,
): Promise<void> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.processName) {
    throw ApiError.unprocessable("Session is not running");
  }
  const live = await ensureSessionProcessAlive(row);
  if (!live.processName) {
    throw ApiError.unprocessable("Session is not running");
  }
  await getHostClient().processResize(live.processName, cols, rows);
}

export async function streamSessionOutput(
  id: string,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.processName) {
    throw ApiError.unprocessable("Session is not running");
  }
  const live = await ensureSessionProcessAlive(row);
  if (!live.processName) {
    throw ApiError.unprocessable("Session is not running");
  }
  return getHostClient().streamProcessOutput(
    live.processName,
    logPath(id),
    signal,
  );
}
