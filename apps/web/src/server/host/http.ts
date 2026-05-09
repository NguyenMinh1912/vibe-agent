import "server-only";

import { and, eq } from "drizzle-orm";

import {
  AgentLaunchResponseSchema,
  AgentOutputChunkSchema,
  AgentRunChunkSchema,
  AgentRunResponseSchema,
  BrowseFolderResponseSchema,
  CreateFolderResponseSchema,
  CreatePullRequestResponseSchema,
  EnsureIssueWorktreeResponseSchema,
  GetDiffResponseSchema,
  HealthResponseSchema,
  ListActiveAgentRunsResponseSchema,
  ListRunningSessionsResponseSchema,
  OpenEditorResponseSchema,
  PROTOCOL_VERSION,
  SearchProjectFilesResponseSchema,
  type AgentOutputChunk,
  type AgentRunChunk,
  type CreateFolderRequest,
  type CreatePullRequestRequest,
  type EnsureIssueWorktreeRequest,
  type GetDiffRequest,
  type OpenEditorRequest,
  type SearchProjectFilesRequest,
  type TmuxBootstrapRequest,
  type TmuxHasSessionRequest,
  type TmuxKillSessionRequest,
  type TmuxSendKeysRequest,
} from "@vibe/host-protocol";
import { z } from "zod";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { globalTerminals } from "@/lib/db/schema";
import { findIssueById } from "@/server/issues/issue.repository";
import { finalizePullRequest } from "@/server/issues/pr";
import { findProjectById } from "@/server/projects/project.repository";
import {
  issueBranchName,
  issueWorktreePath,
} from "@/server/sessions/worktree";
import {
  GLOBAL_TERMINAL_SHELL_COMMAND,
  globalTerminalLogPath,
  globalTerminalTmuxName,
  type GlobalTerminalDTO,
} from "@/server/terminal/global-terminal";

import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";
import { subscribeHostStream } from "./streaming";

/**
 * HTTP-backed {@link HostClient}. Methods listed in this file go over the
 * wire to the host service; everything else falls through to the existing
 * in-process implementation.
 *
 * As more modules move into the host service in later phases, additional
 * methods get reimplemented here and removed from the in-process impl.
 */
export function createHttpHostClient(opts: {
  baseUrl: string;
  token: string;
}): HostClient {
  const baseUrl = opts.baseUrl.replace(/\/$/, "");
  const headers: Record<string, string> = {
    authorization: `Bearer ${opts.token}`,
    "content-type": "application/json",
    "x-host-protocol-version": PROTOCOL_VERSION,
  };

  async function request<T>(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    parse: (raw: unknown) => T,
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        // The host runs alongside the web app on the same trusted network,
        // but if the process is hung we still don't want to hold an HTTP
        // connection open forever.
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      throw ApiError.internal(
        `host service unreachable: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (res.status === 426) {
      throw ApiError.internal(
        `host service requires a different protocol version (sent ${PROTOCOL_VERSION})`,
      );
    }
    if (!res.ok) {
      throw await translateError(res);
    }
    const raw = await res.json();
    return parse(raw);
  }

  const get = <T>(path: string, parse: (raw: unknown) => T) =>
    request("GET", path, undefined, parse);

  const post = <T>(path: string, body: unknown, parse: (raw: unknown) => T) =>
    request("POST", path, body, parse);

  const ensureIssueWorktreeImpl: HostClient["ensureIssueWorktree"] = async (
    input,
  ) => {
    const body: EnsureIssueWorktreeRequest = input;
    const result = await post("/v1/worktrees/ensure", body, (raw) =>
      EnsureIssueWorktreeResponseSchema.parse(raw),
    );
    return result.worktreePath;
  };

  const tmuxBootstrap = (body: TmuxBootstrapRequest) =>
    post("/v1/tmux/bootstrap", body, () => undefined);
  const tmuxHasSession = (body: TmuxHasSessionRequest) =>
    post("/v1/tmux/has-session", body, (raw) =>
      z.object({ exists: z.boolean() }).parse(raw),
    );
  const tmuxKillSession = (body: TmuxKillSessionRequest) =>
    post("/v1/tmux/kill-session", body, () => undefined);
  const tmuxSendKeys = (body: TmuxSendKeysRequest) =>
    post("/v1/tmux/send-keys", body, () => undefined);

  /**
   * Pick a tmux name for a freshly-created global terminal that doesn't
   * collide with an orphaned session left over from a previous run.
   * Mirrors the in-process impl's logic so a terminal created either way
   * ends up with a similar name.
   */
  async function chooseGlobalTerminalTmuxName(id: string): Promise<string> {
    const desired = globalTerminalTmuxName(id);
    const { exists } = await tmuxHasSession({ name: desired });
    return exists ? `vibe-gt-${id}` : desired;
  }

  /**
   * SSE-formatted ReadableStream that subscribes to a host
   * `terminal-output` stream and produces the same wire format the
   * existing route handler expects: `data: <base64>\n\n` per chunk plus
   * a 15s `: ping\n\n` heartbeat.
   */
  function terminalOutputSseStream(
    name: string,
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
          for await (const msg of subscribeHostStream(
            "terminal-output",
            { name, outputPath },
            signal,
          )) {
            if (msg.type === "chunk") {
              // Payload is the base64 string from the host handler.
              send(`data: ${String(msg.payload)}\n\n`);
            } else {
              // end / error → stop streaming. The browser EventSource
              // will reconnect; the route handler can re-subscribe.
              break;
            }
          }
        } catch {
          // Underlying WS dropped — let the browser reconnect.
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

  return {
    ...inProcessHostClient,

    health: () => get("/v1/health", (raw) => HealthResponseSchema.parse(raw)),
    listRunningSessions: () =>
      get("/v1/sessions/running", (raw) =>
        ListRunningSessionsResponseSchema.parse(raw),
      ),

    // ---- Tmux primitives + streamTmuxOutput -------------------------
    // Promoted from the private closures above. session.service and
    // terminal-resume now route their tmux calls through HostClient, so
    // the same source code works in both in-process and HTTP modes.
    tmuxBootstrap: (input) => tmuxBootstrap(input),
    tmuxHasSession: async (name) =>
      (await tmuxHasSession({ name })).exists,
    tmuxKillSession: (name) => tmuxKillSession({ name }),
    tmuxSendKeysLiteral: (name, data) =>
      tmuxSendKeys({ name, data, raw: false }),
    streamTmuxOutput: async (name, outputPath, signal) =>
      terminalOutputSseStream(name, outputPath, signal),

    launchAgent: (spec) =>
      post("/v1/agent/launch", spec, (raw) =>
        AgentLaunchResponseSchema.parse(raw),
      ),

    runAgent: (spec) =>
      post("/v1/agent/run", spec, (raw) =>
        AgentRunResponseSchema.parse(raw),
      ),

    reattachAgentRun: (input) =>
      post("/v1/agent/reattach", input, () => undefined),

    listActiveAgentRuns: () =>
      get("/v1/agent/active", (raw) =>
        ListActiveAgentRunsResponseSchema.parse(raw).runs,
      ),

    cancelAgentRun: (sessionId) =>
      post("/v1/agent/cancel", { sessionId }, () => undefined),

    streamAgentOutput: (params, signal) =>
      // Adapt the WS stream into an AsyncIterable<AgentOutputChunk>:
      // each chunk on the WS arrives as ServerMessage{type: "chunk",
      // payload: <encoded AgentOutputChunk>}, and end/error stop
      // iteration.
      (async function* () {
        for await (const msg of subscribeHostStream(
          "agent-output",
          params,
          signal,
        )) {
          if (msg.type === "chunk") {
            const chunk: AgentOutputChunk = AgentOutputChunkSchema.parse(
              msg.payload,
            );
            yield chunk;
            // The host emits an `exit` chunk and then ends the
            // subscription — we yield the chunk first, then exit on
            // the subsequent `end` message.
          } else {
            return;
          }
        }
      })(),

    streamAgentRun: (params, signal) =>
      (async function* () {
        for await (const msg of subscribeHostStream(
          "agent-events",
          params,
          signal,
        )) {
          if (msg.type === "chunk") {
            const chunk: AgentRunChunk = AgentRunChunkSchema.parse(msg.payload);
            yield chunk;
          } else {
            return;
          }
        }
      })(),

    cleanupAgent: (input) =>
      post("/v1/agent/cleanup", input, () => undefined),

    browseFolder: (input) => {
      // Drop empty/undefined to keep the URL tidy.
      const qs = input.path ? `?path=${encodeURIComponent(input.path)}` : "";
      return get(`/v1/filesystem/browse${qs}`, (raw) =>
        BrowseFolderResponseSchema.parse(raw),
      );
    },

    createFolder: (input) => {
      const body: CreateFolderRequest = input;
      return post("/v1/filesystem/create-folder", body, (raw) =>
        CreateFolderResponseSchema.parse(raw),
      );
    },

    openInVSCode: (path, options = {}) => {
      const body: OpenEditorRequest = { path, sshHost: options.sshHost };
      return post("/v1/editor/open", body, (raw) =>
        OpenEditorResponseSchema.parse(raw),
      );
    },

    ensureIssueWorktree: ensureIssueWorktreeImpl,

    searchProjectFiles: async (projectId, query) => {
      // The host service deliberately doesn't talk to the projects table —
      // we resolve the repoPath here and pass it across the boundary, so
      // the host stays a stateless filesystem worker.
      const project = await findProjectById(projectId);
      if (!project) throw ApiError.notFound("Project not found");
      const body: SearchProjectFilesRequest = {
        repoPath: project.repoPath,
        query: query.q,
        limit: query.limit,
      };
      return post("/v1/filesystem/search", body, (raw) =>
        SearchProjectFilesResponseSchema.parse(raw),
      );
    },

    getIssueDiff: async (issueId) => {
      // Same pattern as searchProjectFiles: host doesn't talk to the
      // issues/projects tables, so we compute the worktree path here.
      const issue = await findIssueById(issueId);
      if (!issue) throw ApiError.notFound("Issue not found");
      const project = await findProjectById(issue.projectId);
      if (!project) throw ApiError.notFound("Project not found");

      const body: GetDiffRequest = {
        worktreePath: issueWorktreePath(project.repoPath, issue.key),
      };
      return post("/v1/git/diff", body, (raw) =>
        GetDiffResponseSchema.parse(raw),
      );
    },

    createPullRequest: async (issueId, input) => {
      const issue = await findIssueById(issueId);
      if (!issue) throw ApiError.notFound("Issue not found");
      const project = await findProjectById(issue.projectId);
      if (!project) throw ApiError.notFound("Project not found");

      // Make sure the worktree exists on the host before pushing — same
      // call the in-process impl does today.
      await ensureIssueWorktreeImpl({
        repoPath: project.repoPath,
        issueKey: issue.key,
      });

      const body: CreatePullRequestRequest = {
        worktreePath: issueWorktreePath(project.repoPath, issue.key),
        branchName: issueBranchName(issue.key),
        title: input.title,
        body: input.body,
        draft: input.draft,
        base: input.base,
      };
      const result = await post("/v1/git/pr", body, (raw) =>
        CreatePullRequestResponseSchema.parse(raw),
      );

      // DB write + event broadcast stay on the web side — only the
      // git/gh shell-out moved across the boundary.
      await finalizePullRequest(issueId, result.url);
      return result;
    },

    // ---- Global terminals (Phase 2) -----------------------------------
    // listGlobalTerminals + renameGlobalTerminal stay on the in-process
    // impl: they're pure DB ops with no host side. Only the four methods
    // that touch tmux are reimplemented here.

    createGlobalTerminal: async (userId, input = {}) => {
      const cwd =
        input.cwd?.trim() ||
        (await import("node:os")).homedir();
      const title = input.title?.trim() || "Terminal";

      // Insert first to claim a UUID; tmux name is replaced once we know
      // the row id and have checked for orphan collisions.
      const [row] = await db
        .insert(globalTerminals)
        .values({
          userId,
          title,
          cwd,
          tmuxName: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        })
        .returning();

      const tmuxName = await chooseGlobalTerminalTmuxName(row.id);
      await db
        .update(globalTerminals)
        .set({ tmuxName, updatedAt: new Date() })
        .where(eq(globalTerminals.id, row.id));

      try {
        await tmuxBootstrap({
          name: tmuxName,
          cwd,
          command: GLOBAL_TERMINAL_SHELL_COMMAND,
          initialPrompt: "",
          outputPath: globalTerminalLogPath(row.id),
          pipeDelayMs: 800,
        });
      } catch (err) {
        // Roll back the row if tmux failed to boot — otherwise the
        // terminal is unreachable forever and shows up as a broken tab.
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
      await tmuxKillSession({ name: row.tmuxName });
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

      // Recover from a tmux server restart: if the named session is gone,
      // recreate it before sending input. Mirrors the in-process
      // ensureTmux() helper.
      const { exists } = await tmuxHasSession({ name: row.tmuxName });
      if (!exists) {
        await tmuxBootstrap({
          name: row.tmuxName,
          cwd: row.cwd,
          command: GLOBAL_TERMINAL_SHELL_COMMAND,
          initialPrompt: "",
          outputPath: globalTerminalLogPath(row.id),
          pipeDelayMs: 800,
        });
      }
      await tmuxSendKeys({ name: row.tmuxName, data, raw: false });
    },

    streamGlobalTerminalOutput: async (id, userId, signal) => {
      const row = await db.query.globalTerminals.findFirst({
        where: and(
          eq(globalTerminals.id, id),
          eq(globalTerminals.userId, userId),
        ),
      });
      if (!row) throw ApiError.notFound("Terminal not found");

      const { exists } = await tmuxHasSession({ name: row.tmuxName });
      if (!exists) {
        await tmuxBootstrap({
          name: row.tmuxName,
          cwd: row.cwd,
          command: GLOBAL_TERMINAL_SHELL_COMMAND,
          initialPrompt: "",
          outputPath: globalTerminalLogPath(row.id),
          pipeDelayMs: 800,
        });
      }

      return terminalOutputSseStream(
        row.tmuxName,
        globalTerminalLogPath(row.id),
        signal,
      );
    },
  };
}

const HOST_TO_API_CODE = {
  bad_request: "badRequest",
  unauthorized: "unauthorized",
  forbidden: "forbidden",
  not_found: "notFound",
  conflict: "conflict",
  unprocessable: "unprocessable",
  internal: "internal",
} as const;

async function translateError(res: Response): Promise<ApiError> {
  // Host returns { error: { code, message } } for HostError throws, plain
  // text otherwise. Any malformed body collapses to a generic 500.
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return ApiError.internal(
      `host service responded ${res.status} ${res.statusText}`,
    );
  }
  const err = (body as { error?: { code?: string; message?: string } }).error;
  if (!err?.code || !err?.message) {
    return ApiError.internal(
      `host service responded ${res.status} with an unrecognized error body`,
    );
  }
  const factoryName =
    HOST_TO_API_CODE[err.code as keyof typeof HOST_TO_API_CODE] ?? "internal";
  return ApiError[factoryName](err.message);
}
