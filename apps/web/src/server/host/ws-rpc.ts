import "server-only";

import {
  AgentContextUsageResponseSchema,
  AgentRunChunkSchema,
  AgentRunResponseSchema,
  BrowseFolderResponseSchema,
  CreateFolderResponseSchema,
  CreatePullRequestResponseSchema,
  EnsureIssueWorktreeResponseSchema,
  GetCommitsResponseSchema,
  GetDiffResponseSchema,
  HealthResponseSchema,
  ListActiveAgentRunsResponseSchema,
  ListBranchesResponseSchema,
  ListRunningSessionsResponseSchema,
  OpenEditorResponseSchema,
  SaveUploadResponseSchema,
  SearchProjectFilesResponseSchema,
  type AgentRunChunk,
  type BrowseFolderRequest,
  type CreateFolderRequest,
  type CreatePullRequestRequest,
  type EnsureIssueWorktreeRequest,
  type GetCommitsRequest,
  type GetDiffRequest,
  type ListBranchesRequest,
  type OpenEditorRequest,
  type ProcessHasRequest,
  type ProcessKillRequest,
  type ProcessResizeRequest,
  type ProcessStartRequest,
  type ProcessWriteRequest,
  type SaveUploadRequest,
  type SearchProjectFilesRequest,
} from "@vibe/host-protocol";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { globalTerminals } from "@/lib/db/schema";
import {
  getHostConnectionRegistry,
  HostDisconnectedError,
  HostRpcError,
  HostRpcTimeoutError,
} from "@/server/host-agent/registry";
import { findIssueById } from "@/server/issues/issue.repository";
import {
  failPullRequestCreation,
  finalizePullRequest,
  markPrCreationPending,
} from "@/server/issues/pr";
import { findProjectById } from "@/server/projects/project.repository";
import {
  issueBranchName,
  issueWorktreePath,
} from "@/server/sessions/worktree";
import {
  GLOBAL_TERMINAL_SHELL_COMMAND,
  globalTerminalLogPath,
  globalTerminalProcessName,
  type GlobalTerminalDTO,
} from "@/server/terminal/global-terminal";

import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";

/**
 * HostClient that routes RPCs over the WebSocket the host opened to
 * this web app. Constructed lazily — each method resolves the active
 * connection at call time so adapter instances survive disconnect /
 * reconnect cycles.
 *
 * Mirrors the method list in `http.ts` one-to-one: same method names
 * are ported, same DB-resolution patterns (e.g. `getIssueDiff` looks
 * up project/issue here and only sends path strings across the wire,
 * keeping the host stateless about web's tables).
 *
 * Methods not yet ported (streaming, global terminals) fall through
 * to `inProcessHostClient`. Once every HostClient method has a
 * WS-RPC implementation here the legacy inbound HTTP server in
 * `apps/host` can be deleted (M2.5 cleanup).
 */
export function createWsRpcHostClient(hostId: string): HostClient {
  function requireConnection() {
    const conn = getHostConnectionRegistry().get(hostId);
    if (!conn) {
      throw ApiError.unprocessable(
        `Host is not connected. Start the local agent or pick a different host.`,
      );
    }
    return conn;
  }

  async function rpc<T>(method: string, params: unknown): Promise<T> {
    const conn = requireConnection();
    try {
      return await conn.callRpc<T>(method, params);
    } catch (err) {
      throw translateError(err);
    }
  }

  /**
   * SSE-formatted ReadableStream that subscribes to a host
   * `terminal-output` stream over the agent link. Same `data:
   * <base64>\n\n` wire format the existing route handlers expect plus
   * a 15s `: ping\n\n` heartbeat. Mirrors `terminalOutputSseStream`
   * in `http.ts` so swapping transports is a no-op for the browser.
   *
   * `name` is optional — omit it for CI/CD step streams, which point at
   * a plain log file with no live tmux session to re-attach to.
   */
  function terminalOutputSseStream(
    name: string | undefined,
    outputPath: string,
    signal: AbortSignal,
  ): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (frame: string): void => {
          try {
            controller.enqueue(encoder.encode(frame));
          } catch {
            // already closed
          }
        };
        const heartbeat = setInterval(() => send(`: ping\n\n`), 15_000);
        try {
          const conn = requireConnection();
          const params: { name?: string; outputPath: string } = { outputPath };
          if (name) params.name = name;
          for await (const payload of conn.openStream(
            "terminal-output",
            params,
            signal,
          )) {
            // The host emits `{ reset: true }` to tell the browser to clear
            // its terminal before the snapshot; everything else is a base64
            // output chunk. Re-frame to the same SSE contract the in-process
            // producer uses so the browser sees one wire format.
            if (
              payload !== null &&
              typeof payload === "object" &&
              (payload as { reset?: unknown }).reset === true
            ) {
              send(`event: reset\n\n`);
            } else {
              send(`data: ${String(payload)}\n\n`);
            }
          }
        } catch {
          // WS dropped or signal aborted — let the browser reconnect.
        } finally {
          clearInterval(heartbeat);
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      },
    });
  }

  const ensureIssueWorktreeImpl: HostClient["ensureIssueWorktree"] = async (
    input,
  ) => {
    const body: EnsureIssueWorktreeRequest = input;
    const result = await rpc("worktree.ensure", body);
    return EnsureIssueWorktreeResponseSchema.parse(result).worktreePath;
  };

  const processStart = (body: ProcessStartRequest) =>
    rpc<null>("process.start", body).then(() => undefined);
  const processHas = (body: ProcessHasRequest) =>
    rpc("process.has", body).then((raw) =>
      z.object({ exists: z.boolean() }).parse(raw),
    );
  const processKill = (body: ProcessKillRequest) =>
    rpc<null>("process.kill", body).then(() => undefined);
  const processWriteRpc = (body: ProcessWriteRequest) =>
    rpc<null>("process.write", body).then(() => undefined);
  const processResizeRpc = (body: ProcessResizeRequest) =>
    rpc<null>("process.resize", body).then(() => undefined);

  // Avoid colliding with an orphaned handle from a previous boot — same
  // logic the in-process impl uses.
  async function chooseGlobalTerminalProcessName(id: string): Promise<string> {
    const desired = globalTerminalProcessName(id);
    const { exists } = await processHas({ name: desired });
    return exists ? `vibe-gt-${id}` : desired;
  }

  return {
    ...inProcessHostClient,

    health: () =>
      rpc("health", null).then((raw) => HealthResponseSchema.parse(raw)),

    listRunningSessions: () =>
      rpc("sessions.running", null).then((raw) =>
        ListRunningSessionsResponseSchema.parse(raw),
      ),

    // ---- Process primitives ---------------------------------------------

    processStart: (input) => processStart(input),
    processHas: async (name) => (await processHas({ name })).exists,
    processKill: (name) => processKill({ name }),
    processWrite: (name, data) => processWriteRpc({ name, data }),
    processResize: (name, cols, rows) =>
      processResizeRpc({ name, cols, rows }),
    streamProcessOutput: async (name, outputPath, signal) =>
      terminalOutputSseStream(name, outputPath, signal),

    // ---- Agent runtime --------------------------------------------------

    runAgent: (spec) =>
      rpc("agent.run", spec).then((raw) =>
        AgentRunResponseSchema.parse(raw),
      ),

    reattachAgentRun: (input) =>
      rpc<null>("agent.reattach", input).then(() => undefined),

    listActiveAgentRuns: () =>
      rpc("agent.active", null).then(
        (raw) => ListActiveAgentRunsResponseSchema.parse(raw).runs,
      ),

    cancelAgentRun: (sessionId) =>
      rpc<null>("agent.cancel", { sessionId }).then(() => undefined),

    getAgentContextUsage: (sessionId) =>
      rpc("agent.contextUsage", { sessionId }).then((raw) =>
        AgentContextUsageResponseSchema.parse(raw),
      ),

    streamAgentRun: (params, signal) =>
      (async function* (): AsyncIterable<AgentRunChunk> {
        const conn = requireConnection();
        for await (const payload of conn.openStream(
          "agent-events",
          params,
          signal,
        )) {
          yield AgentRunChunkSchema.parse(payload);
        }
      })(),

    cleanupAgent: (input) =>
      rpc<null>("agent.cleanup", input).then(() => undefined),

    // CLI transcript tail — the PTY runs on this host, so the tailer must
    // too (the transcript file is local to it). Override the in-process
    // default so we don't tail a non-existent file in the web process.
    startCliTranscriptTail: (input) =>
      rpc<null>("agent.cliTailStart", input).then(() => undefined),
    stopCliTranscriptTail: (sessionId) =>
      rpc<null>("agent.cliTailStop", { sessionId }).then(() => undefined),

    // ---- Filesystem ----------------------------------------------------

    browseFolder: (input) => {
      const body: BrowseFolderRequest = { path: input.path };
      return rpc("filesystem.browse", body).then((raw) =>
        BrowseFolderResponseSchema.parse(raw),
      );
    },

    createFolder: (input) => {
      const body: CreateFolderRequest = input;
      return rpc("filesystem.createFolder", body).then((raw) =>
        CreateFolderResponseSchema.parse(raw),
      );
    },

    searchProjectFiles: async (projectId, query) => {
      const project = await findProjectById(projectId);
      if (!project) throw ApiError.notFound("Project not found");
      const body: SearchProjectFilesRequest = {
        repoPath: project.repoPath,
        query: query.q,
        limit: query.limit,
      };
      return rpc("filesystem.search", body).then((raw) =>
        SearchProjectFilesResponseSchema.parse(raw),
      );
    },

    // ---- Uploads -------------------------------------------------------

    saveUpload: (input) => {
      const body: SaveUploadRequest = input;
      return rpc("upload.save", body).then((raw) =>
        SaveUploadResponseSchema.parse(raw),
      );
    },

    // ---- Editor --------------------------------------------------------

    openInVSCode: (path, options = {}) => {
      const body: OpenEditorRequest = { path, sshHost: options.sshHost };
      return rpc("editor.open", body).then((raw) =>
        OpenEditorResponseSchema.parse(raw),
      );
    },

    // ---- Worktrees -----------------------------------------------------

    ensureIssueWorktree: ensureIssueWorktreeImpl,

    listRepoBranches: (input) => {
      const body: ListBranchesRequest = input;
      return rpc("git.branches", body).then((raw) =>
        ListBranchesResponseSchema.parse(raw),
      );
    },

    // ---- Issue diff / PR ------------------------------------------------

    getIssueDiff: async (issueId, commits) => {
      const issue = await findIssueById(issueId);
      if (!issue) throw ApiError.notFound("Issue not found");
      const project = await findProjectById(issue.projectId);
      if (!project) throw ApiError.notFound("Project not found");
      const body: GetDiffRequest = {
        worktreePath: issueWorktreePath(project.repoPath, issue.key),
        commits,
      };
      return rpc("git.diff", body).then((raw) =>
        GetDiffResponseSchema.parse(raw),
      );
    },

    getIssueCommits: async (issueId) => {
      const issue = await findIssueById(issueId);
      if (!issue) throw ApiError.notFound("Issue not found");
      const project = await findProjectById(issue.projectId);
      if (!project) throw ApiError.notFound("Project not found");
      const body: GetCommitsRequest = {
        worktreePath: issueWorktreePath(project.repoPath, issue.key),
      };
      return rpc("git.commits", body).then((raw) =>
        GetCommitsResponseSchema.parse(raw).commits,
      );
    },

    createPullRequest: async (issueId, input) => {
      const issue = await findIssueById(issueId);
      if (!issue) throw ApiError.notFound("Issue not found");
      const project = await findProjectById(issue.projectId);
      if (!project) throw ApiError.notFound("Project not found");

      await markPrCreationPending(issueId);

      // Fire-and-forget: the slow path (worktree ensure → git push → gh
      // pr create) drains in the background. The UI flips to the
      // pending state on this method's return and picks up the URL or
      // the failure reason from the next `issue.updated` event.
      void (async () => {
        try {
          await ensureIssueWorktreeImpl({
            repoPath: project.repoPath,
            issueKey: issue.key,
            baseBranch: project.worktreeBaseBranch ?? undefined,
          });
          const body: CreatePullRequestRequest = {
            worktreePath: issueWorktreePath(project.repoPath, issue.key),
            branchName: issueBranchName(issue.key),
            title: input.title,
            body: input.body,
            draft: input.draft,
            base: input.base,
          };
          const result = await rpc("git.pr", body).then((raw) =>
            CreatePullRequestResponseSchema.parse(raw),
          );
          await finalizePullRequest(issueId, result.url);
        } catch (err) {
          await failPullRequestCreation(issueId, err);
        }
      })();

      return { status: "pending" };
    },

    // ---- Global terminals ----------------------------------------------
    // listGlobalTerminals + renameGlobalTerminal stay in fall-through —
    // pure DB ops. The four below orchestrate web-side DB writes with
    // host-side tmux primitives, mirroring http.ts:346-470.

    createGlobalTerminal: async (userId, input = {}) => {
      const cwd =
        input.cwd?.trim() ||
        (await import("node:os")).homedir();
      const title = input.title?.trim() || "Terminal";
      const { currentHostId } = await import("./context");
      const hostId = currentHostId() ?? null;

      const [row] = await db
        .insert(globalTerminals)
        .values({
          userId,
          title,
          cwd,
          hostId,
          processName: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        })
        .returning();

      const processName = await chooseGlobalTerminalProcessName(row.id);
      await db
        .update(globalTerminals)
        .set({ processName, updatedAt: new Date() })
        .where(eq(globalTerminals.id, row.id));

      try {
        await processStart({
          name: processName,
          cwd,
          command: GLOBAL_TERMINAL_SHELL_COMMAND,
          initialPrompt: "",
          outputPath: globalTerminalLogPath(row.id),
        });
      } catch (err) {
        await db
          .delete(globalTerminals)
          .where(eq(globalTerminals.id, row.id))
          .catch(() => undefined);
        throw err;
      }

      const dto: GlobalTerminalDTO = { id: row.id, title, cwd };
      return dto;
    },

    deleteGlobalTerminal: async (id, userId) => {
      const row = await db.query.globalTerminals.findFirst({
        where: and(
          eq(globalTerminals.id, id),
          eq(globalTerminals.userId, userId),
        ),
      });
      if (!row) throw ApiError.notFound("Terminal not found");
      await processKill({ name: row.processName });
      await db
        .delete(globalTerminals)
        .where(
          and(
            eq(globalTerminals.id, id),
            eq(globalTerminals.userId, userId),
          ),
        );
    },

    sendGlobalTerminalInput: async (id, userId, data) => {
      const row = await db.query.globalTerminals.findFirst({
        where: and(
          eq(globalTerminals.id, id),
          eq(globalTerminals.userId, userId),
        ),
      });
      if (!row) throw ApiError.notFound("Terminal not found");

      const { exists } = await processHas({ name: row.processName });
      if (!exists) {
        await processStart({
          name: row.processName,
          cwd: row.cwd,
          command: GLOBAL_TERMINAL_SHELL_COMMAND,
          initialPrompt: "",
          outputPath: globalTerminalLogPath(row.id),
        });
      }
      await processWriteRpc({ name: row.processName, data });
    },

    resizeGlobalTerminal: async (id, userId, cols, rows) => {
      const row = await db.query.globalTerminals.findFirst({
        where: and(
          eq(globalTerminals.id, id),
          eq(globalTerminals.userId, userId),
        ),
      });
      if (!row) throw ApiError.notFound("Terminal not found");
      const { exists } = await processHas({ name: row.processName });
      if (!exists) return;
      await processResizeRpc({ name: row.processName, cols, rows });
    },

    streamGlobalTerminalOutput: async (id, userId, signal) => {
      const row = await db.query.globalTerminals.findFirst({
        where: and(
          eq(globalTerminals.id, id),
          eq(globalTerminals.userId, userId),
        ),
      });
      if (!row) throw ApiError.notFound("Terminal not found");

      const { exists } = await processHas({ name: row.processName });
      if (!exists) {
        await processStart({
          name: row.processName,
          cwd: row.cwd,
          command: GLOBAL_TERMINAL_SHELL_COMMAND,
          initialPrompt: "",
          outputPath: globalTerminalLogPath(row.id),
        });
      }

      return terminalOutputSseStream(
        row.processName,
        globalTerminalLogPath(row.id),
        signal,
      );
    },

    // ---- CI/CD host runtime (VIBE-145) ----------------------------------

    cicdStartRun: (input) =>
      rpc<{ accepted: true }>("cicd.startRun", input),

    cicdCancelRun: (runId) =>
      rpc<{ accepted: true }>("cicd.cancelRun", { runId }),

    cicdRemoveWorktreeAndState: (input) =>
      rpc<{ ok: true }>("cicd.removeWorktree", input),

    // The host's `terminal-output` stream is keyed by tmux name +
    // output path; for CI/CD steps we don't need the tmux name (the
    // log is already a plain file and the tmux session is gone by the
    // time the user opens the run), so omit `name` so the host tails
    // the file directly without trying to re-attach pipe-pane.
    streamCiCdStep: async (_stepRunId, logPath, signal) =>
      terminalOutputSseStream(undefined, logPath, signal),
  };
}

/**
 * Map the registry's typed errors onto `ApiError` so route handlers
 * return a useful status code and message instead of a generic 500.
 * Errors thrown by the host itself (`HostRpcError`) carry a code we
 * already mirror in `ApiError`, so reuse it.
 */
function translateError(err: unknown): Error {
  if (err instanceof HostDisconnectedError) {
    return ApiError.unprocessable(
      "Host disconnected while the request was in flight",
    );
  }
  if (err instanceof HostRpcTimeoutError) {
    return ApiError.internal(err.message);
  }
  if (err instanceof HostRpcError) {
    const factory =
      HOST_RPC_CODE_TO_API[err.code as keyof typeof HOST_RPC_CODE_TO_API] ??
      "internal";
    return ApiError[factory](err.message);
  }
  if (err instanceof Error) return err;
  return new Error(String(err));
}

const HOST_RPC_CODE_TO_API = {
  bad_request: "badRequest",
  unauthorized: "unauthorized",
  forbidden: "forbidden",
  not_found: "notFound",
  conflict: "conflict",
  unprocessable: "unprocessable",
  internal: "internal",
} as const;
