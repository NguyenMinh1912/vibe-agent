import "server-only";

import { PROTOCOL_VERSION } from "@vibe/host-protocol";

import * as ciCdHost from "@/server/ci-cd/host";
import { openInVSCode } from "@/server/editor";
import {
  listWorktreeDocsTree,
  listWorktreeTree,
  readWorktreeFile,
  writeWorktreeFile,
} from "@/server/editor-files";
import {
  browseFolder,
  createFolder,
  searchProjectFiles,
} from "@/server/filesystem";
import { listRepoBranches } from "@/server/git/branches";
import {
  cleanupIssueResources,
  commitStaged,
  createPullRequest,
  discardChanges,
  getIssueCommits,
  getIssueDiff,
  getIssuePullRequest,
  getScmFileDiff,
  getScmStatus,
  stageFiles,
  unstageFiles,
} from "@/server/issues";
import { listProjectPullRequests, mergePullRequest } from "@/server/projects";
import { processHost } from "@/server/process";
import { applyProcessSeed } from "@/server/process/seed";
import { pathForKey, writeUploadBytes } from "@/server/uploads/storage";
import * as agent from "@/server/sessions/agent";
import * as cliTranscript from "@/server/sessions/cli-transcript";
import * as sessionService from "@/server/sessions/session.service";
import { ensureIssueWorktree } from "@/server/sessions/worktree";
import {
  createGlobalTerminal,
  deleteGlobalTerminal,
  listGlobalTerminals,
  renameGlobalTerminal,
  resizeGlobalTerminal,
  sendGlobalTerminalInput,
  streamGlobalTerminalOutput,
} from "@/server/terminal";

import { inProcessStreamAgentRun } from "./in-process-agent-run";
import {
  cancelAgentRunInProcess,
  getAgentContextUsageInProcess,
  listActiveAgentRunsInProcess,
  reattachAgentRunInProcess,
  startAgentRunInProcess,
} from "./in-process-agent-runtime";
import { inProcessStreamProcessOutput } from "./in-process-stream";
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
  // ---- Process primitives ---------------------------------------------
  // ProcessHost truncates the log on open, so callers always get a
  // file-tail that starts at byte 0 after a (re)start.
  processStart: async (input) => {
    // Seed any isolated config home (codex CODEX_HOME) + adapter files before
    // spawning. Same applier the paired host runs, so codex behaves the same
    // whether the PTY is owned in-process or by a remote host.
    await applyProcessSeed(input);
    await processHost.start({
      name: input.name,
      cwd: input.cwd,
      command: input.command,
      env: input.env,
      logPath: input.outputPath,
      mode: "pty",
    });
    if (input.initialPrompt.trim().length > 0) {
      const handle = processHost.get(input.name);
      if (handle) {
        handle.write(input.initialPrompt);
        handle.write("\r");
      }
    }
  },
  processHas: async (name) => processHost.has(name),
  processKill: async (name) => {
    const handle = processHost.get(name);
    if (handle) await handle.kill("SIGKILL").catch(() => undefined);
  },
  processWrite: async (name, data) => {
    const handle = processHost.get(name);
    if (handle) handle.write(data);
  },
  processResize: async (name, cols, rows) => {
    const handle = processHost.get(name);
    if (handle) handle.resize(cols, rows);
  },
  streamProcessOutput: async (name, outputPath, signal) =>
    inProcessStreamProcessOutput(name, outputPath, signal),

  // ---- Agent runtime --------------------------------------------------
  // The runtime singleton lives in `in-process-agent-runtime.ts` — it
  // holds the active-run map and owns process spawning. HTTP mode
  // delegates the same surface to the host service.
  runAgent: (spec) => startAgentRunInProcess(spec),
  reattachAgentRun: async (input) => reattachAgentRunInProcess(input),
  listActiveAgentRuns: async () => listActiveAgentRunsInProcess(),
  streamAgentRun: (params, signal) => inProcessStreamAgentRun(params, signal),
  // SDK runtime owns no temp files (VIBE-178). The wire RPC stays in
  // the HostClient surface so older callers don't break; the
  // implementation is a no-op.
  cleanupAgent: async () => {},

  // CLI transcript tail — in-process the PTY runs in this process, so we
  // tail the transcript locally and finalise inline (the web ingest path
  // is only used when a separate host owns the PTY).
  startCliTranscriptTail: (input) =>
    cliTranscript.startCliTranscriptTailInProcess(input),
  stopCliTranscriptTail: async (sessionId) =>
    cliTranscript.stopCliTranscriptWatcher(sessionId),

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

  // ---- Uploads --------------------------------------------------------
  // In-process: the host IS the web app, so write to the same uploads dir
  // the canonical bytes already live in and hand back the absolute path.
  saveUpload: async (input) => {
    await writeUploadBytes(
      input.storageKey,
      Buffer.from(input.contentBase64, "base64"),
    );
    return { absPath: pathForKey(input.storageKey) };
  },

  // ---- Worktrees ------------------------------------------------------
  ensureIssueWorktree,
  listRepoBranches,

  // ---- Worktree file editor -------------------------------------------
  listWorktreeTree,
  listWorktreeDocsTree,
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
  resizeSession: (id, cols, rows) =>
    sessionService.resizeSession(id, cols, rows),
  streamSessionOutput: (id, signal) =>
    sessionService.streamSessionOutput(id, signal),

  // ---- Agent runtime --------------------------------------------------
  // Routes directly to the in-process runtime so the lifecycle is
  // tracked in one place (the same place HTTP mode tracks it on the
  // host). The web's high-level `agent.sendAgentMessage` keeps doing
  // the orchestration around it.
  cancelAgentRun: (sessionId) => cancelAgentRunInProcess(sessionId),
  getAgentContextUsage: async (sessionId) => {
    const usage = await getAgentContextUsageInProcess(sessionId);
    return usage === null
      ? { status: "stopped" as const }
      : { status: "live" as const, usage };
  },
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
  resizeGlobalTerminal,
  streamGlobalTerminalOutput,

  // ---- Issues / git ---------------------------------------------------
  getIssueDiff,
  getIssueCommits,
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
  ensureCiCdWorktree: (input) => ciCdHost.ensureCiCdWorktree(input),
  startCiCdStep: (input) => ciCdHost.startCiCdStep(input),
  streamCiCdStep: async (stepRunId, logPath, signal) =>
    ciCdHost.streamCiCdStep(stepRunId, logPath, signal),
  waitCiCdStep: (input) => ciCdHost.waitCiCdStep(input),
  finalizeCiCdRun: (input) => ciCdHost.finalizeCiCdRun(input),
  removeCiCdWorktree: (input) => ciCdHost.removeCiCdWorktree(input),

  // ---- CI/CD host runtime (VIBE-145) ----------------------------------
  // The host-routed CI/CD path requires a paired host service. In the
  // pure in-process path (no agent-link WS, CICD_RUN_ON_HOST=true)
  // there's no apps/host runtime to dispatch into; refuse loudly so
  // the operator knows to start one or flip the flag off.
  cicdStartRun: () => {
    throw cicdNotAvailable();
  },
  cicdCancelRun: () => {
    throw cicdNotAvailable();
  },
  cicdRemoveWorktreeAndState: () => {
    throw cicdNotAvailable();
  },
};

function cicdNotAvailable(): Error {
  return new Error(
    "CICD_RUN_ON_HOST=true requires a paired host service. " +
      "Start it with `pnpm host:dev` (and register it via /hosts) or " +
      "set CICD_RUN_ON_HOST=false to use the legacy in-process orchestrator.",
  );
}
