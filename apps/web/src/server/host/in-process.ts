import "server-only";

import { openInVSCode } from "@/server/editor";
import { browseFolder, searchProjectFiles } from "@/server/filesystem";
import {
  cleanupIssueResources,
  createPullRequest,
  getIssueDiff,
} from "@/server/issues";
import {
  cancelAgentRun,
  getAgentHistory,
  isAgentRunning,
  resumeAgentInTerminal,
  sendAgentMessage,
  subscribeAgent,
} from "@/server/sessions/agent";
import {
  findActivePreviewSession,
  listAllSessions,
  listSessionsByIssue,
  sendInput,
  startOrRestartPreviewSession,
  startSession,
  stopPreviewSession,
  stopSession,
  streamSessionOutput,
} from "@/server/sessions/session.service";
import { ensureIssueWorktree } from "@/server/sessions/worktree";
import {
  createGlobalTerminal,
  deleteGlobalTerminal,
  listGlobalTerminals,
  renameGlobalTerminal,
  sendGlobalTerminalInput,
  streamGlobalTerminalOutput,
} from "@/server/terminal";

import type { HostClient } from "./protocol";

/**
 * In-process implementation of {@link HostClient}. Delegates straight to the
 * existing server modules. Used until the host service is split out into its
 * own process and an HTTP-backed client takes over.
 */
export const inProcessHostClient: HostClient = {
  // Filesystem
  browseFolder,
  searchProjectFiles,

  // Worktrees
  ensureIssueWorktree,

  // Sessions
  listAllSessions,
  listSessionsByIssue,
  startSession,
  startOrRestartPreviewSession,
  stopPreviewSession,
  findActivePreviewSession,
  stopSession,
  sendInput,
  streamSessionOutput,

  // Agent runtime
  cancelAgentRun,
  getAgentHistory,
  isAgentRunning,
  subscribeAgent,
  sendAgentMessage,
  resumeAgentInTerminal,

  // Global terminals
  createGlobalTerminal,
  listGlobalTerminals,
  renameGlobalTerminal,
  deleteGlobalTerminal,
  sendGlobalTerminalInput,
  streamGlobalTerminalOutput,

  // Issues / git
  getIssueDiff,
  cleanupIssueResources,
  createPullRequest,

  // Editor
  openInVSCode,
};
