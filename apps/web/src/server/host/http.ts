import "server-only";

import {
  BrowseFolderResponseSchema,
  EnsureIssueWorktreeResponseSchema,
  HealthResponseSchema,
  ListRunningSessionsResponseSchema,
  OpenEditorResponseSchema,
  PROTOCOL_VERSION,
  SearchProjectFilesResponseSchema,
  type EnsureIssueWorktreeRequest,
  type OpenEditorRequest,
  type SearchProjectFilesRequest,
} from "@vibe/host-protocol";

import { ApiError } from "@/lib/api";
import { findProjectById } from "@/server/projects/project.repository";

import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";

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

  return {
    ...inProcessHostClient,

    health: () => get("/v1/health", (raw) => HealthResponseSchema.parse(raw)),
    listRunningSessions: () =>
      get("/v1/sessions/running", (raw) =>
        ListRunningSessionsResponseSchema.parse(raw),
      ),

    browseFolder: (input) => {
      // Drop empty/undefined to keep the URL tidy.
      const qs = input.path ? `?path=${encodeURIComponent(input.path)}` : "";
      return get(`/v1/filesystem/browse${qs}`, (raw) =>
        BrowseFolderResponseSchema.parse(raw),
      );
    },

    openInVSCode: (path, options = {}) => {
      const body: OpenEditorRequest = { path, sshHost: options.sshHost };
      return post("/v1/editor/open", body, (raw) =>
        OpenEditorResponseSchema.parse(raw),
      );
    },

    ensureIssueWorktree: async (input) => {
      const body: EnsureIssueWorktreeRequest = input;
      const result = await post("/v1/worktrees/ensure", body, (raw) =>
        EnsureIssueWorktreeResponseSchema.parse(raw),
      );
      return result.worktreePath;
    },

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
