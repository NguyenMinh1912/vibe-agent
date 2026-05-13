import {
  AgentCancelRequestSchema,
  AgentCleanupRequestSchema,
  AgentReattachRequestSchema,
  AgentRunRequestSchema,
  BrowseFolderRequestSchema,
  CicdCancelRunRequestSchema,
  CicdRemoveWorktreeRequestSchema,
  CicdStartRunRequestSchema,
  CreateFolderRequestSchema,
  CreatePullRequestRequestSchema,
  EnsureIssueWorktreeRequestSchema,
  GetDiffRequestSchema,
  OpenEditorRequestSchema,
  PROTOCOL_VERSION,
  RemoveIssueWorktreeRequestSchema,
  SearchProjectFilesRequestSchema,
  TmuxBootstrapRequestSchema,
  TmuxHasSessionRequestSchema,
  TmuxKillSessionRequestSchema,
  TmuxSendKeysRequestSchema,
} from "@vibe/host-protocol";

import { cleanupAgentRun } from "./agent/cleanup";
import {
  cancelAgentRun,
  listActiveAgentRuns,
  reattachAgentRun,
  startAgentRun,
} from "./agent/runtime";
import * as cicdRuntime from "./ci-cd/runtime";
import { getDiff } from "./diff";
import { openInVSCode } from "./editor";
import { browseFolder } from "./filesystem/browse";
import { createFolder } from "./filesystem/create-folder";
import { searchProjectFiles } from "./filesystem/search";
import { createPullRequest } from "./pr";
import {
  tmuxBootstrap,
  tmuxHasSession,
  tmuxKillSession,
  tmuxSendKeyRaw,
  tmuxSendKeysLiteral,
} from "./tmux";
import {
  ensureIssueWorktree,
  removeIssueWorktree,
} from "./worktree";

/**
 * Each handler validates its own `params` shape (the transport hands
 * over the raw decoded JSON) and returns a JSON-serialisable result.
 * Thrown errors are wrapped into structured `rpc-result` failure
 * frames by the caller.
 *
 * Method names use dot notation (`<module>.<action>`) and mirror the
 * existing HTTP routes in `index.ts` one-to-one so the legacy server
 * and the WS-RPC server stay in lockstep — the same module function
 * is invoked by both transports for any given RPC.
 */
export type MethodHandler = (params: unknown) => Promise<unknown> | unknown;

export const methods: Record<string, MethodHandler> = {
  health: () => ({
    ok: true as const,
    version: PROTOCOL_VERSION,
    name: "vibe-agent",
  }),

  // Empty until the agent runtime starts tracking sessions across the
  // boundary. Matches the legacy `/v1/sessions/running` route.
  "sessions.running": () => [],

  // ---- Filesystem ----------------------------------------------------

  "filesystem.browse": async (params) => {
    const input = BrowseFolderRequestSchema.parse(params);
    return browseFolder(input);
  },

  "filesystem.search": async (params) => {
    const input = SearchProjectFilesRequestSchema.parse(params);
    return searchProjectFiles(input);
  },

  "filesystem.createFolder": async (params) => {
    const input = CreateFolderRequestSchema.parse(params);
    return createFolder(input);
  },

  // ---- Editor --------------------------------------------------------

  "editor.open": async (params) => {
    const input = OpenEditorRequestSchema.parse(params);
    return openInVSCode(input);
  },

  // ---- Worktrees -----------------------------------------------------

  "worktree.ensure": async (params) => {
    const input = EnsureIssueWorktreeRequestSchema.parse(params);
    return ensureIssueWorktree(input);
  },

  "worktree.remove": async (params) => {
    const input = RemoveIssueWorktreeRequestSchema.parse(params);
    return removeIssueWorktree(input);
  },

  // ---- Diff / PR -----------------------------------------------------

  "git.diff": async (params) => {
    const input = GetDiffRequestSchema.parse(params);
    return getDiff(input);
  },

  "git.pr": async (params) => {
    const input = CreatePullRequestRequestSchema.parse(params);
    return createPullRequest(input);
  },

  // ---- Tmux primitives -----------------------------------------------

  "tmux.bootstrap": async (params) => {
    const input = TmuxBootstrapRequestSchema.parse(params);
    await tmuxBootstrap(input);
    return null;
  },

  "tmux.hasSession": async (params) => {
    const input = TmuxHasSessionRequestSchema.parse(params);
    return { exists: await tmuxHasSession(input.name) };
  },

  "tmux.killSession": async (params) => {
    const input = TmuxKillSessionRequestSchema.parse(params);
    await tmuxKillSession(input.name);
    return null;
  },

  "tmux.sendKeys": async (params) => {
    const input = TmuxSendKeysRequestSchema.parse(params);
    if (input.raw) {
      await tmuxSendKeyRaw(input.name, input.data);
    } else {
      await tmuxSendKeysLiteral(input.name, input.data);
    }
    return null;
  },

  // ---- Agent runtime -------------------------------------------------

  "agent.run": async (params) => {
    const input = AgentRunRequestSchema.parse(params);
    return startAgentRun(input);
  },

  "agent.cancel": async (params) => {
    const input = AgentCancelRequestSchema.parse(params);
    await cancelAgentRun(input.sessionId);
    return null;
  },

  "agent.reattach": async (params) => {
    const input = AgentReattachRequestSchema.parse(params);
    reattachAgentRun(input);
    return null;
  },

  "agent.active": () => ({ runs: listActiveAgentRuns() }),

  "agent.cleanup": async (params) => {
    const input = AgentCleanupRequestSchema.parse(params);
    await cleanupAgentRun(input);
    return null;
  },

  // ---- CI/CD runtime -------------------------------------------------

  "cicd.startRun": async (params) => {
    const input = CicdStartRunRequestSchema.parse(params);
    return cicdRuntime.startRun(input);
  },

  "cicd.cancelRun": async (params) => {
    const input = CicdCancelRunRequestSchema.parse(params);
    return cicdRuntime.cancelRun(input.runId);
  },

  "cicd.removeWorktree": async (params) => {
    const input = CicdRemoveWorktreeRequestSchema.parse(params);
    return cicdRuntime.removeWorktree(input);
  },
};
