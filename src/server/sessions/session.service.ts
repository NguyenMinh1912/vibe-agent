import "server-only";

import { spawn } from "node:child_process";

import { ApiError } from "@/lib/api";
import type { Session } from "@/lib/db/schema/sessions";
import type {
  AgentMode,
  AgentModel,
  AgentRunStatus,
  CreateSessionInput,
  SessionDTO,
  SessionKind,
} from "@/lib/validations/session-schema";
import { getAgentById } from "@/server/agents/agent.service";
import { findIssueById } from "@/server/issues/issue.repository";
import { findProjectById } from "@/server/projects/project.repository";

import { persistAndBroadcast, sendAgentMessage } from "./agent";
import { buildAgentPrompt, executionModeToAgentMode } from "./agent-prompt";
import {
  deleteSession as deleteSessionRow,
  findPreviewSessionByIssue,
  findSessionById,
  insertSession,
  listSessionsByIssue as listRows,
  updateSession,
} from "./session.repository";
import {
  logPath,
  tmuxBootstrap,
  tmuxHasSession,
  tmuxKillSession,
  tmuxName,
  tmuxPipePane,
  tmuxSendKeysLiteral,
} from "./tmux";
import {
  createWorktree,
  ensureWorktree,
  removeWorktree,
  worktreePathFor,
} from "./worktree";

// Sessions start as a plain interactive login shell in the worktree. The
// headless agent runs out-of-band; the terminal tab is for the user to drop
// into a shell or manually resume the headless claude session via
// `claude --resume <id>` if they want.
const SHELL_COMMAND = 'exec "${SHELL:-bash}" -l';

function toSessionDTO(row: Session): SessionDTO {
  return {
    id: row.id,
    issueId: row.issueId,
    kind: row.kind as SessionKind,
    worktreePath: row.worktreePath,
    branchName: row.branchName,
    tmuxSessionName: row.tmuxSessionName,
    status: row.status,
    agentClaudeSessionId: row.agentClaudeSessionId,
    agentModel: (row.agentModel as AgentModel | null) ?? null,
    agentMode: (row.agentMode as AgentMode | null) ?? null,
    agentRunStatus: row.agentRunStatus as AgentRunStatus,
    agentId: row.agentId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listSessionsByIssue(
  issueId: string,
): Promise<SessionDTO[]> {
  const rows = await listRows(issueId);
  return rows.map(toSessionDTO);
}

export async function getSessionById(id: string): Promise<SessionDTO> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");
  return toSessionDTO(row);
}

export async function startSession(
  input: CreateSessionInput,
): Promise<SessionDTO> {
  const kind: SessionKind = input.kind ?? "agent";
  if (kind === "preview") {
    return startOrRestartPreviewSession(input.issueId);
  }

  const issue = await findIssueById(input.issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const created = await insertSession({
    issueId: issue.id,
    kind,
    status: "pending",
  });

  const worktreePath = worktreePathFor(project.repoPath, issue.id, created.id);
  const branchName = `vibe/${issue.id.slice(0, 8)}-${created.id.slice(0, 8)}`;
  let name = tmuxName(created.id);
  if (await tmuxHasSession(name)) {
    name = `vibe-${created.id}`;
  }

  try {
    await createWorktree({
      repoPath: project.repoPath,
      worktreePath,
      branchName,
    });
    await tmuxBootstrap({
      name,
      cwd: worktreePath,
      command: SHELL_COMMAND,
      initialPrompt: "",
      outputPath: logPath(created.id),
    });
  } catch (err) {
    await tmuxKillSession(name);
    await removeWorktree({ repoPath: project.repoPath, worktreePath });
    await updateSession(created.id, { status: "stopped" });
    throw err;
  }

  const updated = await updateSession(created.id, {
    worktreePath,
    branchName,
    tmuxSessionName: name,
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
      const prompt = buildAgentPrompt(
        agent.promptTemplate,
        issue.title,
        issue.description,
      );
      await sendAgentMessage(created.id, {
        prompt,
        model: agent.model,
        mode: executionModeToAgentMode(agent.executionMode),
      });
      const reread = await findSessionById(created.id);
      if (reread) return toSessionDTO(reread);
    } catch (err) {
      await persistAndBroadcast(created.id, {
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to start agent",
      });
    }
  }

  return toSessionDTO(updated);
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
  const command = `exec "\${SHELL:-bash}" -lc '${escaped}'`;

  const existing = await findPreviewSessionByIssue(issueId);
  const sessionRow =
    existing ??
    (await insertSession({
      issueId: issue.id,
      kind: "preview",
      status: "pending",
    }));

  const worktreePath =
    sessionRow.worktreePath ??
    worktreePathFor(project.repoPath, issue.id, sessionRow.id);
  const branchName =
    sessionRow.branchName ??
    `vibe/${issue.id.slice(0, 8)}-${sessionRow.id.slice(0, 8)}`;

  // Always tear down any prior tmux process for this session before
  // re-bootstrapping, to avoid attaching a stale pane.
  if (sessionRow.tmuxSessionName) {
    await tmuxKillSession(sessionRow.tmuxSessionName);
  }
  let name = tmuxName(sessionRow.id);
  if (await tmuxHasSession(name)) {
    await tmuxKillSession(name);
  }
  if (await tmuxHasSession(name)) {
    name = `vibe-${sessionRow.id}`;
  }

  try {
    if (existing && existing.worktreePath) {
      await ensureWorktree({
        repoPath: project.repoPath,
        worktreePath,
        branchName,
      });
    } else {
      await createWorktree({
        repoPath: project.repoPath,
        worktreePath,
        branchName,
      });
    }
    await tmuxBootstrap({
      name,
      cwd: worktreePath,
      command,
      initialPrompt: "",
      outputPath: logPath(sessionRow.id),
    });
  } catch (err) {
    await tmuxKillSession(name);
    if (!existing) {
      // Only clean up the worktree on first-time failures; for restarts we
      // want to keep the user's work intact.
      await removeWorktree({ repoPath: project.repoPath, worktreePath });
    }
    await updateSession(sessionRow.id, { status: "stopped" });
    throw err;
  }

  const updated = await updateSession(sessionRow.id, {
    worktreePath,
    branchName,
    tmuxSessionName: name,
    status: "running",
  });
  if (!updated) throw ApiError.internal("Failed to finalize session");
  return toSessionDTO(updated);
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
  if (row.tmuxSessionName) {
    await tmuxKillSession(row.tmuxSessionName);
  }
  const updated = await updateSession(row.id, { status: "stopped" });
  return toSessionDTO(updated ?? row);
}

export async function stopSession(id: string): Promise<SessionDTO> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");

  if (row.tmuxSessionName) {
    await tmuxKillSession(row.tmuxSessionName);
  }
  if (row.worktreePath) {
    const project = await findProjectById((await findIssueById(row.issueId))!.projectId);
    if (project) {
      await removeWorktree({
        repoPath: project.repoPath,
        worktreePath: row.worktreePath,
      });
    }
  }

  const updated = await updateSession(id, { status: "stopped" });
  return toSessionDTO(updated ?? row);
}

export async function deleteSession(id: string): Promise<void> {
  await stopSession(id).catch(() => undefined);
  const ok = await deleteSessionRow(id);
  if (!ok) throw ApiError.notFound("Session not found");
}

export async function sendInput(id: string, data: string): Promise<void> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.tmuxSessionName) {
    throw ApiError.unprocessable("Session is not running");
  }
  await tmuxSendKeysLiteral(row.tmuxSessionName, data);
}

export async function streamSessionOutput(
  id: string,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const row = await findSessionById(id);
  if (!row) throw ApiError.notFound("Session not found");
  if (!row.tmuxSessionName) {
    throw ApiError.unprocessable("Session is not running");
  }

  const name = row.tmuxSessionName;
  const file = logPath(id);
  const encoder = new TextEncoder();

  // Make sure pipe-pane is active. tmux pipe-pane with -o toggles, so calling
  // it on an already-piping pane disables it; we instead detect "no pipe" by
  // sending the command unconditionally on the first connect of a process
  // restart. To stay safe, we only call it if the log file does not exist.
  try {
    const { stat } = await import("node:fs/promises");
    await stat(file);
  } catch {
    await tmuxPipePane(name, file).catch(() => undefined);
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      const startTail = (): ReturnType<typeof spawn> => {
        const proc = spawn("tail", ["-c", "+1", "-f", file], {
          stdio: ["ignore", "pipe", "pipe"],
        });
        proc.stdout.on("data", (chunk: Buffer) => {
          controller.enqueue(
            encoder.encode(`data: ${chunk.toString("base64")}\n\n`),
          );
        });
        proc.on("exit", () => close());
        return proc;
      };

      let tail = startTail();

      // Retry once after 200 ms if the file isn't there yet (tmux hasn't
      // flushed any output).
      const retryTimer = setTimeout(() => {
        if (closed) return;
        if (tail.exitCode !== null) {
          tail = startTail();
        }
      }, 200);

      const heartbeat = setInterval(() => {
        if (closed) return;
        controller.enqueue(encoder.encode(`: ping\n\n`));
      }, 15_000);

      signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        clearTimeout(retryTimer);
        try {
          tail.kill("SIGTERM");
        } catch {
          // ignore
        }
        close();
      });
    },
  });
}
