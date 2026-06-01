import { NextResponse } from "next/server";

import {
  ApiError,
  handler,
  requireActor,
  type Actor,
  type ActorSessionContext,
} from "@/lib/api";
import type { NextRequest } from "next/server";
import { handleMessage } from "@/server/mcp";
import {
  RpcErrorCode,
  rpcError,
  type JsonRpcResponse,
} from "@/server/mcp/protocol";
import { findIssueById } from "@/server/issues/issue.repository";
import { findProjectById } from "@/server/projects/project.repository";
import { findSessionById } from "@/server/sessions/session.repository";

// MCP "Streamable HTTP" transport, stateless variant. Clients POST a single
// JSON-RPC message; the server replies with a single JSON-RPC response (or
// an empty 202 for notifications). Auth is via either an API key
// (`Authorization: Bearer vibe_…`) or the standard session cookie.

const SESSION_HEADER = "x-vibe-session-id";

export const GET = handler(async () => {
  // We don't run a server-initiated SSE stream, so reject GET upgrades
  // outright. Clients fall back to plain POST request/response.
  throw ApiError.badRequest("MCP endpoint only supports POST");
});

export const POST = handler(async (req) => {
  const actor = await requireActor(req);
  const actorWithSession = await attachSessionContext(req, actor);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonRpcResponse(
      rpcError(
        null,
        RpcErrorCode.PARSE_ERROR,
        "Request body must be valid JSON",
      ),
    );
  }

  // The 2025-03-26+ MCP revisions deprecated JSON-RPC batches over the
  // streamable HTTP transport, so reject arrays explicitly.
  if (Array.isArray(raw)) {
    return jsonRpcResponse(
      rpcError(
        null,
        RpcErrorCode.INVALID_REQUEST,
        "JSON-RPC batches are not supported on this transport",
      ),
    );
  }

  const response = await handleMessage(actorWithSession, raw);

  // Notifications produce no response. Return 202 Accepted with an empty
  // body, per the MCP transport spec.
  if (response === null) {
    return new NextResponse(null, { status: 202 });
  }

  return jsonRpcResponse(response);
});

// Pin the request to a specific session when the client sends the
// X-Vibe-Session-Id header. The header is untrusted, so we verify the
// session exists AND belongs to the agent backing the bearer token
// before populating `sessionContext`. Requests without the header (e.g.
// the agent-detail "copy mcp.json") proceed without session context;
// session-aware tools will report "no session context".
async function attachSessionContext(
  req: NextRequest,
  actor: Actor,
): Promise<Actor> {
  const sessionId = req.headers.get(SESSION_HEADER)?.trim();
  if (!sessionId) return actor;

  const session = await findSessionById(sessionId);
  if (!session) {
    throw ApiError.unauthorized("Unknown session in X-Vibe-Session-Id");
  }
  // A session header is only honoured for agent-bound API keys whose
  // agent owns the session. This prevents one agent's token from
  // impersonating another agent's session.
  if (!actor.agent || session.agentId !== actor.agent.id) {
    throw ApiError.forbidden(
      "Session does not belong to the calling agent",
    );
  }

  const issue = await findIssueById(session.issueId);
  if (!issue) {
    throw ApiError.unauthorized("Session has no issue");
  }
  const project = await findProjectById(issue.projectId);
  if (!project) {
    throw ApiError.unauthorized("Session has no project");
  }

  const sessionContext: ActorSessionContext = {
    sessionId: session.id,
    issueId: issue.id,
    projectId: project.id,
    issueKey: issue.key,
    projectKey: project.key,
    // Guaranteed equal to session.agentId by the ownership check above.
    agentId: actor.agent.id,
  };
  return { ...actor, sessionContext };
}

function jsonRpcResponse(body: JsonRpcResponse): NextResponse {
  return NextResponse.json(body, {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
