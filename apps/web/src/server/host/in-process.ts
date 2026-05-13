import "server-only";

import { PROTOCOL_VERSION } from "@vibe/host-protocol";

import { openInVSCode } from "@/server/editor";
import {
  listWorktreeTree,
  readWorktreeFile,
  writeWorktreeFile,
} from "@/server/editor-files";
import {
  browseFolder,
  createFolder,
  searchProjectFiles,
} from "@/server/filesystem";
import {
  cleanupIssueResources,
  commitStaged,
  createPullRequest,
  discardChanges,
  getIssueDiff,
  getIssuePullRequest,
  getScmFileDiff,
  getScmStatus,
  stageFiles,
  unstageFiles,
} from "@/server/issues";
import { listProjectPullRequests, mergePullRequest } from "@/server/projects";
import * as agent from "@/server/sessions/agent";
import * as sessionService from "@/server/sessions/session.service";
import {
  tmuxBootstrap,
  tmuxHasSession,
  tmuxKillSession,
  tmuxSendKeysLiteral,
} from "@/server/sessions/tmux";
import { ensureIssueWorktree } from "@/server/sessions/worktree";
import {
  createGlobalTerminal,
  deleteGlobalTerminal,
  listGlobalTerminals,
  renameGlobalTerminal,
  sendGlobalTerminalInput,
  streamGlobalTerminalOutput,
} from "@/server/terminal";

import { inProcessStreamAgentRun } from "./in-process-agent-run";
import {
  cancelAgentRunInProcess,
  listActiveAgentRunsInProcess,
  reattachAgentRunInProcess,
  startAgentRunInProcess,
} from "./in-process-agent-runtime";
import { inProcessStreamTmuxOutput } from "./in-process-stream";
import type { HostClient } from "./protocol";

/**
 * In-process implementation of {@link HostClient}. Delegates straight to
 * the existing server modules. Used as the default and as the fallback
 * for any HostClient method the HTTP impl doesn't override.
 *
 * Methods sourced from `session.service` and the agent runtime are
 * accessed through `import * as` namespaces and called inside arrow
 * functions, not captured as values. Those modules import
 * `getHostClient()` from this package; the arrow wrappers let ESM live
 * bindings resolve at call time, so the inevitable circular import
 * order during module init doesn't leave us with `undefined` methods.
 */
export const inProcessHostClient: HostClient = {
  // ---- Tmux primitives ------------------------------------------------
  tmuxBootstrap,
  tmuxHasSession,
  tmuxKillSession,
  tmuxSendKeysLiteral,
  streamTmuxOutput: async (name, outputPath, signal) =>
    inProcessStreamTmuxOutput(name, outputPath, signal),

  // ---- Agent runtime --------------------------------------------------
  // The runtime singleton lives in `in-process-agent-runtime.ts` — it
  // holds the active-run map and owns process spawning. HTTP mode
  // delegates the same surface to the host service.
  runAgent: (spec) => startAgentRunInProcess(spec),
  reattachAgentRun: async (input) => reattachAgentRunInProcess(input),
  listActiveAgentRuns: async () => listActiveAgentRunsInProcess(),
  streamAgentRun: (params, signal) => inProcessStreamAgentRun(params, signal),
  cleanupAgent: async ({ paths }) => {
    const { unlink } = await import("node:fs/promises");
    await Promise.all(
      paths.map((p) =>
        unlink(p).catch(() => {
          // ignore — file may already be gone
        }),
      ),
    );
  },

  // ---- Lifecycle ------------------------------------------------------
  health: async () => ({
    ok: true as const,
    version: PROTOCOL_VERSION,
    name: "@vibe/web (in-process)",
  }),
  listRunningSessions: async () => [],

  // ---- Filesystem -----------------------------------------------------
  browseFolder,
  createFolder,
  searchProjectFiles,

  // ---- Worktrees ------------------------------------------------------
  ensureIssueWorktree,

  // ---- Worktree file editor -------------------------------------------
  listWorktreeTree,
  readWorktreeFile,
  writeWorktreeFile,

  // ---- Sessions (arrow-wrapped to dodge the circular init order) -----
  listAllSessions: () => sessionService.listAllSessions(),
  listSessionsByIssue: (issueId) => sessionService.listSessionsByIssue(issueId),
  startSession: (input) => sessionService.startSession(input),
  startOrRestartPreviewSession: (issueId) =>
    sessionService.startOrRestartPreviewSession(issueId),
  stopPreviewSession: (issueId) => sessionService.stopPreviewSession(issueId),
  findActivePreviewSession: (issueId) =>
    sessionService.findActivePreviewSession(issueId),
  stopSession: (id) => sessionService.stopSession(id),
  sendInput: (id, data) => sessionService.sendInput(id, data),
  streamSessionOutput: (id, signal) =>
    sessionService.streamSessionOutput(id, signal),

  // ---- Agent runtime --------------------------------------------------
  // Routes directly to the in-process runtime so the lifecycle is
  // tracked in one place (the same place HTTP mode tracks it on the
  // host). The web's high-level `agent.sendAgentMessage` keeps doing
  // the orchestration around it.
  cancelAgentRun: (sessionId) => cancelAgentRunInProcess(sessionId),
  getAgentHistory: (sessionId) => agent.getAgentHistory(sessionId),
  getAgentHistoryPage: (sessionId, limit, beforeSeq) =>
    agent.getAgentHistoryPage(sessionId, limit, beforeSeq),
  isAgentRunning: (sessionId) => agent.isAgentRunning(sessionId),
  subscribeAgent: (sessionId, listener) =>
    agent.subscribeAgent(sessionId, listener),
  sendAgentMessage: (sessionId, input) =>
    agent.sendAgentMessage(sessionId, input),
  resumeAgentInTerminal: (sessionId) => agent.resumeAgentInTerminal(sessionId),

  // ---- Global terminals -----------------------------------------------
  createGlobalTerminal,
  listGlobalTerminals,
  renameGlobalTerminal,
  deleteGlobalTerminal,
  sendGlobalTerminalInput,
  streamGlobalTerminalOutput,

  // ---- Issues / git ---------------------------------------------------
  getIssueDiff,
  cleanupIssueResources,
  createPullRequest,
  getIssuePullRequest,
  listProjectPullRequests,
  mergePullRequest,

  // ---- SCM ------------------------------------------------------------
  getScmStatus,
  scmStageFiles: (issueId, paths) => stageFiles(issueId, paths),
  scmUnstageFiles: (issueId, paths) => unstageFiles(issueId, paths),
  scmDiscardChanges: (issueId, paths) => discardChanges(issueId, paths),
  scmCommit: (issueId, message) => commitStaged(issueId, message),
  getScmFileDiff: (issueId, path, source) =>
    getScmFileDiff(issueId, path, source),

  // ---- Editor ---------------------------------------------------------
  openInVSCode,

  // ---- CI/CD ----------------------------------------------------------
  // Stubs only — the runtime (tmux/git/ssh orchestration + auto-commit
  // finalize step) lands in a follow-up commit. Calling any of these
  // from a route today is a programmer error and will throw rather than
  // silently no-op.
  ensureCiCdWorktree: async () => {
    throw new Error("ensureCiCdWorktree not implemented yet");
  },
  startCiCdStep: async () => {
    throw new Error("startCiCdStep not implemented yet");
  },
  streamCiCdStep: async () => {
    throw new Error("streamCiCdStep not implemented yet");
  },
  waitCiCdStep: async () => {
    throw new Error("waitCiCdStep not implemented yet");
  },
  finalizeCiCdRun: async () => {
    throw new Error("finalizeCiCdRun not implemented yet");
  },
  removeCiCdWorktree: async () => {
    throw new Error("removeCiCdWorktree not implemented yet");
  },
};
