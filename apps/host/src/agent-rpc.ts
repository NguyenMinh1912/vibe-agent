import {
  AgentCancelRequestSchema,
  AgentCleanupRequestSchema,
  AgentContextUsageRequestSchema,
  AgentReattachRequestSchema,
  AgentRunRequestSchema,
  BrowseFolderRequestSchema,
  CliTailStartRequestSchema,
  CliTailStopRequestSchema,
  CicdCancelRunRequestSchema,
  CicdRemoveWorktreeRequestSchema,
  CicdStartRunRequestSchema,
  CreateFolderRequestSchema,
  CreatePullRequestRequestSchema,
  EnsureIssueWorktreeRequestSchema,
  GetCommitsRequestSchema,
  GetDiffRequestSchema,
  ListBranchesRequestSchema,
  OpenEditorRequestSchema,
  ProcessHasRequestSchema,
  ProcessKillRequestSchema,
  ProcessStartRequestSchema,
  ProcessResizeRequestSchema,
  ProcessWriteRequestSchema,
  PROTOCOL_VERSION,
  RemoveIssueWorktreeRequestSchema,
  SaveUploadRequestSchema,
  SearchProjectFilesRequestSchema,
} from "@vibe/host-protocol";
import type { z } from "zod";
import { startCliTail, stopCliTail } from "./agent/cli-tailer";
import {
  cancelAgentRun,
  getAgentContextUsage,
  listActiveAgentRuns,
  reattachAgentRun,
  startAgentRun,
} from "./agent/runtime";
import { listRepoBranches } from "./branches";
import * as cicdRuntime from "./ci-cd/runtime";
import { getCommits, getDiff } from "./diff";
import { openInVSCode } from "./editor";
import { browseFolder } from "./filesystem/browse";
import { createFolder } from "./filesystem/create-folder";
import { searchProjectFiles } from "./filesystem/search";
import { createPullRequest } from "./pr";
import { processHost } from "./process";
import { applyProcessSeed } from "./process/seed";
import { saveUpload } from "./uploads";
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
 * Method names use dot notation (`<module>.<action>`). Adding a method
 * is one entry in the table below — `defineMethod` binds the zod
 * schema's inferred input type to the handler signature, so a
 * mismatch is a typecheck error rather than a runtime cast.
 */
export type MethodHandler = (params: unknown) => Promise<unknown> | unknown;

/**
 * Schema-validating handler: schema parses `params`, then `handler`
 * receives the typed input.
 */
function defineMethod<S extends z.ZodTypeAny>(
  name: string,
  schema: S,
  handler: (input: z.infer<S>) => Promise<unknown> | unknown,
): readonly [string, MethodHandler] {
  return [name, async (params) => handler(schema.parse(params))];
}

/**
 * No-params handler: skip schema parsing. Used for `health`, etc.
 */
function defineNullaryMethod(
  name: string,
  handler: () => Promise<unknown> | unknown,
): readonly [string, MethodHandler] {
  return [name, () => handler()];
}

const methodList: ReadonlyArray<readonly [string, MethodHandler]> = [
  defineNullaryMethod("health", () => ({
    ok: true as const,
    version: PROTOCOL_VERSION,
    name: "vibe-agent",
  })),
  // Empty until the agent runtime starts tracking sessions across the
  // boundary. Matches the legacy `/v1/sessions/running` route.
  defineNullaryMethod("sessions.running", () => []),

  // ---- Filesystem ----------------------------------------------------
  defineMethod("filesystem.browse", BrowseFolderRequestSchema, browseFolder),
  defineMethod(
    "filesystem.search",
    SearchProjectFilesRequestSchema,
    searchProjectFiles,
  ),
  defineMethod(
    "filesystem.createFolder",
    CreateFolderRequestSchema,
    createFolder,
  ),

  // ---- Uploads -------------------------------------------------------
  defineMethod("upload.save", SaveUploadRequestSchema, saveUpload),

  // ---- Editor --------------------------------------------------------
  defineMethod("editor.open", OpenEditorRequestSchema, openInVSCode),

  // ---- Worktrees -----------------------------------------------------
  defineMethod(
    "worktree.ensure",
    EnsureIssueWorktreeRequestSchema,
    ensureIssueWorktree,
  ),
  defineMethod(
    "worktree.remove",
    RemoveIssueWorktreeRequestSchema,
    removeIssueWorktree,
  ),

  // ---- Diff / PR -----------------------------------------------------
  defineMethod("git.branches", ListBranchesRequestSchema, listRepoBranches),
  defineMethod("git.diff", GetDiffRequestSchema, getDiff),
  defineMethod("git.commits", GetCommitsRequestSchema, getCommits),
  defineMethod("git.pr", CreatePullRequestRequestSchema, createPullRequest),

  // ---- Process primitives --------------------------------------------
  // Replaces the legacy `tmux.*` RPCs in VIBE-188 phase 6. Backed by
  // `apps/host/src/process` (node-pty for PTY surfaces).
  defineMethod("process.start", ProcessStartRequestSchema, async (input) => {
    // Seed any isolated config home (codex CODEX_HOME) + adapter files on
    // THIS host before spawning, so codex's per-session home lands on the
    // filesystem that owns the PTY.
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
    return null;
  }),
  defineMethod("process.has", ProcessHasRequestSchema, (input) => ({
    exists: processHost.has(input.name),
  })),
  defineMethod("process.kill", ProcessKillRequestSchema, async (input) => {
    const handle = processHost.get(input.name);
    if (handle) await handle.kill("SIGKILL").catch(() => undefined);
    return null;
  }),
  defineMethod("process.write", ProcessWriteRequestSchema, (input) => {
    const handle = processHost.get(input.name);
    if (handle) handle.write(input.data);
    return null;
  }),
  defineMethod("process.resize", ProcessResizeRequestSchema, (input) => {
    const handle = processHost.get(input.name);
    if (handle) handle.resize(input.cols, input.rows);
    return null;
  }),

  // ---- Agent runtime -------------------------------------------------
  defineMethod("agent.run", AgentRunRequestSchema, startAgentRun),
  defineMethod("agent.cancel", AgentCancelRequestSchema, async (input) => {
    await cancelAgentRun(input.sessionId);
    return null;
  }),
  defineMethod("agent.reattach", AgentReattachRequestSchema, (input) => {
    reattachAgentRun(input);
    return null;
  }),
  defineNullaryMethod("agent.active", () => ({ runs: listActiveAgentRuns() })),
  defineMethod(
    "agent.contextUsage",
    AgentContextUsageRequestSchema,
    async (input) => {
      const usage = await getAgentContextUsage(input.sessionId);
      return usage === null
        ? { status: "stopped" as const }
        : { status: "live" as const, usage };
    },
  ),
  // VIBE-178 Phase 4b: agent.cleanup is now a no-op because the SDK
  // runtime owns no temp files. The wire stays so older clients still
  // work; the handler is intentionally trivial.
  defineMethod("agent.cleanup", AgentCleanupRequestSchema, async () => null),

  // VIBE-246: tail an interactive cli-runtime session's transcript into
  // the agent-events outbox so the web finalises it like an SDK run.
  defineMethod("agent.cliTailStart", CliTailStartRequestSchema, (input) => {
    startCliTail(input);
    return null;
  }),
  defineMethod("agent.cliTailStop", CliTailStopRequestSchema, (input) => {
    stopCliTail(input.sessionId);
    return null;
  }),

  // ---- CI/CD runtime -------------------------------------------------
  defineMethod("cicd.startRun", CicdStartRunRequestSchema, cicdRuntime.startRun),
  defineMethod(
    "cicd.cancelRun",
    CicdCancelRunRequestSchema,
    (input) => cicdRuntime.cancelRun(input.runId),
  ),
  defineMethod(
    "cicd.removeWorktree",
    CicdRemoveWorktreeRequestSchema,
    cicdRuntime.removeWorktree,
  ),
];

export const methods: Record<string, MethodHandler> =
  Object.fromEntries(methodList);
