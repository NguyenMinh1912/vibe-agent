import "server-only";

import { ApiError } from "@/lib/api";
import type {
  CreateSessionInput,
  SessionDTO,
  SessionKind,
  SessionWithIssueDTO,
} from "@/lib/validations/session-schema";
import { getAgentById } from "@/server/agents/agent.service";
import { currentHostId, getHostClient } from "@/server/host";
import {
  findIssueById,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import { refreshIssueAgentSnapshot } from "@/server/issues/issue.service";
import { findProjectById } from "@/server/projects/project.repository";

import { cancelAgentRun, persistAndBroadcast, sendAgentMessage } from "./agent";
import { buildAgentPrompt, executionModeToAgentMode } from "./agent-prompt";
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
import { logPath, tmuxName } from "./tmux";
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

export async function listSessionsByIssue(
  issueId: string,
): Promise<SessionDTO[]> {
  const rows = await listRows(issueId);
  return rows.map(toSessionDTO);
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
  input: CreateSessionInput & { promptTemplateOverride?: string },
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
  let name = tmuxName(issue.key, created.id);
  if (await host.tmuxHasSession(name)) {
    name = `vibe-${issue.key}-${created.id}`;
  }

  try {
    await ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
    });
    await host.tmuxBootstrap({
      name,
      cwd: worktreePath,
      command: SHELL_COMMAND,
      initialPrompt: "",
      outputPath: logPath(created.id),
      // pipeDelayMs is vestigial post-VIBE-188; ProcessHost ignores it
      // but the wire schema still has the field with a zero default.
      pipeDelayMs: 0,
    });
  } catch (err) {
    await host.tmuxKillSession(name);
    // Worktree is shared across sessions for this issue — leave it intact.
    await updateSession(created.id, { status: "stopped" });
    throw err;
  }

  const updated = await updateSession(created.id, {
    worktreePath,
    branchName,
    processName: name,
    status: "running",
  });
  if (!updated) throw ApiError.internal("Failed to finalize session");

  if (input.agentId) {
    // Look up the agent and auto-fire the first headless message. Failures
    // here don't fail the session creation — the row already has a worktree
    // and a terminal; we just surface the error as an agent event so the UI
    // can show it.
    try {
      const agent = await getAgentById(input.agentId);
      await updateSession(created.id, { agentId: agent.id });
      const template = input.promptTemplateOverride ?? agent.promptTemplate;
      const prompt = buildAgentPrompt(template, {
        issue_id: issue.id,
        issue_key: issue.key,
        title: issue.title,
        description: issue.description ?? "",
        user_message: "",
        project_id: project.id,
        project_name: project.name,
        agent_id: agent.id,
        agent_name: agent.name,
        agent_model: agent.model,
        agent_execution_mode: agent.executionMode,
      });
      await sendAgentMessage(created.id, {
        prompt,
        model: agent.model,
        mode: executionModeToAgentMode(agent.executionMode),
      });
      // Picking an agent and dispatching the first run flips a fresh
      // backlog issue into "in_progress". Other statuses are user-driven,
      // so we leave them alone.
      if (issue.status === "backlog") {
        await updateIssueRow(issue.id, { status: "in_progress" });
        await refreshIssueAgentSnapshot(issue.id);
      }
      const reread = await findSessionById(created.id);
      if (reread) {
        const dto = toSessionDTO(reread);
        publishSessionEvent(issue.id, { type: "session.created", session: dto });
        return dto;
      }
    } catch (err) {
      await persistAndBroadcast(created.id, {
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to start agent",
      });
    }
  }

  const dto = toSessionDTO(updated);
  publishSessionEvent(issue.id, { type: "session.created", session: dto });
  return dto;
}

// Each issue has at most one preview session row that lives across runs:
// stopping kills the tmux process but keeps the row + worktree, so a later
// "run preview" reuses the same session, branch, and checkout instead of
// piling up new ones.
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

  // tmux passes this string to `/bin/sh -c`, which expands `${SHELL:-bash}`
  // and then runs the user's login shell with -lc so PATH/nvm/asdf are set
  // up. After the script exits we drop back to an interactive login shell so
  // the user can see the exit code and re-run.
  const escaped = `${script}; exec "$SHELL" -l`.replace(/'/g, `'\\''`);
  const command = `exec "\${SHELL:-bash}" -lc '${escaped.replace(/'/g, "'\\''")}'`;

  const existing = await findPreviewSessionByIssue(issueId);
  // Same rationale as `startSession`: stamp the host this preview is
  // bound to so stop/restart route to the right machine. A restart
  // of an existing preview keeps the original host_id even if the
  // user has since switched their active host.
  const ambientHostId = currentHostId();
  const sessionRow =
    existing ?? (await insertSession({
      issueId: issue.id,
      kind: "preview",
      status: "pending",
      hostId: ambientHostId ?? null,
    }));

  // All sessions for an issue (including preview) share one worktree.
  const worktreePath = issueWorktreePath(project.repoPath, issue.key);
  const branchName = issueBranchName(issue.key);

  // Always tear down any prior tmux process for this session before
  // re-bootstrapping, to avoid attaching a stale pane.
  const host = getHostClient();
  if (sessionRow.processName) {
    await host.tmuxKillSession(sessionRow.processName);
  }
  let name = tmuxName(issue.key, sessionRow.id);
  if (await host.tmuxHasSession(name)) {
    await host.tmuxKillSession(name);
  }
  if (await host.tmuxHasSession(name)) {
    name = `vibe-${issue.key}-${sessionRow.id}`;
  }

  try {
    await ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
    });
    await host.tmuxBootstrap({
      name,
      cwd: worktreePath,
      command,
      initialPrompt: "",
      outputPath: logPath(sessionRow.id),
      pipeDelayMs: 0,
    });
  } catch (err) {
    await host.tmuxKillSession(name);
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

// Stops the preview session's tmux process but keeps the row and worktree
// so it can be restarted later from the same checkout.
export async function stopPreviewSession(
  issueId: string,
): Promise<SessionDTO | null> {
  const row = await findPreviewSessionByIssue(issueId);
  if (!row) return null;
  if (row.processName) {
    await getHostClient().tmuxKillSession(row.processName);
  }
  const updated = await updateSession(row.id, { status: "stopped" });
  const dto = toSessionDTO(updated ?? row);
  publishSessionEvent(issueId, { type: "session.updated", session: dto });
  return dto;
}

export async function stopSession(id: string): Promise<SessionDTO> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");

  // The headless agent runs in its own tmux, separate from the terminal.
  // Without cancelling it here, killing the terminal tmux below leaves the
  // agent process alive and the UI stuck with agentRunStatus="running",
  // which keeps the Send button disabled. cancelAgentRun is a no-op when
  // no run is registered for this session, so it's safe to always call.
  await cancelAgentRun(id);

  if (row.processName) {
    await getHostClient().tmuxKillSession(row.processName);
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

export async function sendInput(id: string, data: string): Promise<void> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.processName) {
    throw ApiError.unprocessable("Session is not running");
  }
  await getHostClient().tmuxSendKeysLiteral(row.processName, data);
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
  return getHostClient().streamTmuxOutput(
    row.processName,
    logPath(id),
    signal,
  );
}
