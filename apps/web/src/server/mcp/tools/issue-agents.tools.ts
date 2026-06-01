import "server-only";

import { z } from "zod";

import type { Actor } from "@/lib/api";
import { assertCanAccessIssue } from "@/server/auth/access";
import { findAgentById } from "@/server/agents/agent.repository";
import {
  getHostClient,
  getHostClientForSession,
  withHostClient,
} from "@/server/host";
import { createAgentIssueComment } from "@/server/comments";
import type { Session } from "@/lib/db/schema/sessions";
import {
  findLatestAgentSessionByAgent,
  findSessionById,
  listSessionsByIssue,
  type SessionWithAgent,
} from "@/server/sessions/session.repository";

import { parseArgs, textResult } from "./helpers";
import type { ToolDefinition, ToolResult } from "./types";

// These tools let one agent see and message the other agents working on the
// same issue. They are only meaningful when the MCP request is pinned to a
// session (the launcher-rendered .mcp.json sends X-Vibe-Session-Id), so each
// resolves the calling session's issue first and refuses otherwise.

type SessionContext = {
  sessionId: string;
  issueId: string;
  agentId: string;
};

// Resolve the issue + calling agent from the session context, or return an
// `isError` result the handler can short-circuit on. Mirrors the no-context
// handling in the *_my_issue_context tools.
function requireSessionContext(
  actor: Actor,
): SessionContext | { error: ToolResult } {
  const ctx = actor.sessionContext;
  if (!ctx) {
    return {
      error: textResult(
        "No session context: the *_issue_agent(s) tools are only available when called from inside a vibe-agent session.",
        { isError: true },
      ),
    };
  }
  return {
    sessionId: ctx.sessionId,
    issueId: ctx.issueId,
    agentId: ctx.agentId,
  };
}

type AgentSessionView = {
  sessionId: string;
  agentId: string | null;
  agentName: string | null;
  status: Session["status"];
  agentRunStatus: Session["agentRunStatus"];
  currentTask: string | null;
  pendingQuestion: boolean;
  isSelf: boolean;
  updatedAt: string;
};

function toAgentSessionView(
  row: SessionWithAgent,
  selfSessionId: string,
): AgentSessionView {
  return {
    sessionId: row.session.id,
    agentId: row.session.agentId,
    agentName: row.agentName,
    status: row.session.status,
    agentRunStatus: row.session.agentRunStatus,
    currentTask: row.session.currentTask,
    pendingQuestion: row.session.pendingQuestionAt !== null,
    isSelf: row.session.id === selfSessionId,
    updatedAt: row.session.updatedAt.toISOString(),
  };
}

function summarizeAgentSession(view: AgentSessionView): string {
  const name = view.agentName ?? "(unnamed agent)";
  const self = view.isSelf ? " (you)" : "";
  const task = view.currentTask ? ` — "${view.currentTask}"` : "";
  const waiting = view.pendingQuestion ? " [waiting on user]" : "";
  return `${name}${self}: ${view.agentRunStatus}${waiting}${task} [session ${view.sessionId}]`;
}

// True when the agent is actively driving a turn, checked both against the
// persisted status and the live registry on the host that owns the run (the
// status column can lag a beat behind the process). Mirrors the comment
// reply-forward gate in the issue-comments route.
async function isTargetRunning(target: Session): Promise<boolean> {
  if (target.agentRunStatus === "running") return true;
  const sessionHost = getHostClient(target.hostId ?? null);
  return withHostClient(sessionHost, () =>
    sessionHost.isAgentRunning(target.id),
  );
}

const listIssueAgentsTool: ToolDefinition = {
  name: "list_issue_agents",
  description:
    "List every agent session working on the issue the calling agent is currently running against, including the caller itself. Returns each session's id, backing agent id/name, run status, current task and whether it is waiting on the user. Use `get_issue_agent_status` for a single agent and `send_issue_agent_message` to message one. Only available from inside a vibe-agent session.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {},
  },
  async handler(actor) {
    const resolved = requireSessionContext(actor);
    if ("error" in resolved) return resolved.error;
    const { issueId, sessionId } = resolved;
    await assertCanAccessIssue(actor.user.id, actor.user.role, issueId, "view");
    const rows = (await listSessionsByIssue(issueId)).filter(
      (r) => r.session.kind === "agent",
    );
    const views = rows.map((r) => toAgentSessionView(r, sessionId));
    const summary =
      views.length === 0
        ? "(no agent sessions on this issue)"
        : views.map(summarizeAgentSession).join("\n");
    return {
      content: [
        { type: "text", text: summary },
        { type: "text", text: JSON.stringify(views, null, 2) },
      ],
    };
  },
};

const GetIssueAgentStatusArgs = z
  .object({
    sessionId: z.string().uuid({ message: "sessionId must be a UUID" }).optional(),
    agentId: z.string().uuid({ message: "agentId must be a UUID" }).optional(),
  })
  .refine((v) => Boolean(v.sessionId) !== Boolean(v.agentId), {
    message: "Provide exactly one of sessionId or agentId",
  });

const getIssueAgentStatusTool: ToolDefinition = {
  name: "get_issue_agent_status",
  description:
    "Check the live status of another agent working on the current issue, identified by either its sessionId or its agentId. Returns run status, current task, whether it is waiting on the user, and whether a run is live on its host right now. Only resolves agents/sessions attached to the calling agent's issue. Only available from inside a vibe-agent session.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      sessionId: {
        type: "string",
        format: "uuid",
        description: "Target agent session id. Mutually exclusive with agentId.",
      },
      agentId: {
        type: "string",
        format: "uuid",
        description:
          "Target agent id; resolves to that agent's most recent session on this issue. Mutually exclusive with sessionId.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const resolved = requireSessionContext(actor);
    if ("error" in resolved) return resolved.error;
    const { issueId, sessionId } = resolved;
    const input = parseArgs(
      "get_issue_agent_status",
      GetIssueAgentStatusArgs,
      rawArgs,
    );
    await assertCanAccessIssue(actor.user.id, actor.user.role, issueId, "view");

    const target = input.sessionId
      ? await findSessionById(input.sessionId)
      : input.agentId
        ? await findLatestAgentSessionByAgent(issueId, input.agentId)
        : null;
    if (!target || target.issueId !== issueId || target.kind !== "agent") {
      return textResult(
        input.sessionId
          ? `No agent session ${input.sessionId} found on the current issue.`
          : `No agent session for agent ${input.agentId} found on the current issue.`,
        { isError: true },
      );
    }

    const agent = target.agentId ? await findAgentById(target.agentId) : null;
    const live = await isTargetRunning(target);
    const status = {
      sessionId: target.id,
      agentId: target.agentId,
      agentName: agent?.name ?? null,
      status: target.status,
      agentRunStatus: target.agentRunStatus,
      liveRunning: live,
      currentTask: target.currentTask,
      pendingQuestion: target.pendingQuestionAt !== null,
      isSelf: target.id === sessionId,
      updatedAt: target.updatedAt.toISOString(),
    };
    const name = status.agentName ?? "(unnamed agent)";
    return {
      content: [
        {
          type: "text",
          text: `${name}: ${status.agentRunStatus}${
            live ? " (live)" : ""
          }${status.currentTask ? ` — "${status.currentTask}"` : ""}`,
        },
        { type: "text", text: JSON.stringify(status, null, 2) },
      ],
    };
  },
};

const SendIssueAgentMessageArgs = z
  .object({
    message: z.string().trim().min(1).max(5000),
    sessionId: z.string().uuid({ message: "sessionId must be a UUID" }).optional(),
    agentId: z.string().uuid({ message: "agentId must be a UUID" }).optional(),
  })
  .refine((v) => Boolean(v.sessionId) !== Boolean(v.agentId), {
    message: "Provide exactly one of sessionId or agentId",
  });

const sendIssueAgentMessageTool: ToolDefinition = {
  name: "send_issue_agent_message",
  description:
    "Send a message to another agent working on the current issue, identified by either its sessionId or its agentId. The message is delivered into that agent's session as a new turn (it will run to handle it) and is also posted as a comment on the issue for visibility. The target must be idle — if it is mid-run the call returns an error and you should retry once it is done (poll with `get_issue_agent_status`). You cannot message your own session. Only available from inside a vibe-agent session.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["message"],
    properties: {
      message: {
        type: "string",
        minLength: 1,
        maxLength: 5000,
        description: "The message to deliver to the target agent.",
      },
      sessionId: {
        type: "string",
        format: "uuid",
        description: "Target agent session id. Mutually exclusive with agentId.",
      },
      agentId: {
        type: "string",
        format: "uuid",
        description:
          "Target agent id; resolves to that agent's most recent session on this issue. Mutually exclusive with sessionId.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const resolved = requireSessionContext(actor);
    if ("error" in resolved) return resolved.error;
    const { issueId, sessionId, agentId: senderAgentId } = resolved;
    const input = parseArgs(
      "send_issue_agent_message",
      SendIssueAgentMessageArgs,
      rawArgs,
    );
    await assertCanAccessIssue(actor.user.id, actor.user.role, issueId, "edit");

    const target = input.sessionId
      ? await findSessionById(input.sessionId)
      : input.agentId
        ? await findLatestAgentSessionByAgent(issueId, input.agentId)
        : null;
    if (!target || target.issueId !== issueId || target.kind !== "agent") {
      return textResult(
        input.sessionId
          ? `No agent session ${input.sessionId} found on the current issue.`
          : `No agent session for agent ${input.agentId} found on the current issue.`,
        { isError: true },
      );
    }
    if (target.id === sessionId) {
      return textResult("You cannot send a message to your own session.", {
        isError: true,
      });
    }

    if (await isTargetRunning(target)) {
      return textResult(
        `Target agent (session ${target.id}) is currently running. Wait for it to go idle (check with get_issue_agent_status) and try again.`,
        { isError: true },
      );
    }

    const sender = await findAgentById(senderAgentId);
    const senderName = sender?.name ?? "another agent";
    const targetAgent = target.agentId
      ? await findAgentById(target.agentId)
      : null;
    const targetName = targetAgent?.name ?? "agent";

    // Visible record on the issue thread, authored by the sending agent and
    // tied to its own session.
    const commentBody = `**→ ${targetName}** (message from **${senderName}**)\n\n${input.message}`;
    let commentId: string | null = null;
    try {
      const comment = await createAgentIssueComment(
        issueId,
        senderAgentId,
        sessionId,
        commentBody,
      );
      commentId = comment.id;
    } catch {
      // The comment is only a courtesy record; never block delivery on it.
    }

    // Deliver into the target session via the host that owns it (sticky to
    // the host the session was started on, not the caller's). Prefix with
    // attribution so the receiving agent knows who to reply to.
    const prompt = `[Message from "${senderName}" — another agent working on this issue. Reply by calling send_issue_agent_message with agentId ${senderAgentId}.]\n\n${input.message}`;
    try {
      const sessionHost = await getHostClientForSession(target.id);
      await withHostClient(sessionHost, () =>
        sessionHost.sendAgentMessage(target.id, { prompt }),
      );
    } catch (err) {
      const reason = err instanceof Error ? err.message : "unknown error";
      return textResult(
        `Failed to deliver the message to the target agent: ${reason}`,
        { isError: true },
      );
    }

    return {
      content: [
        {
          type: "text",
          text: `Message delivered to ${targetName} (session ${target.id}); it will process it on its next turn.`,
        },
        {
          type: "text",
          text: JSON.stringify(
            { targetSessionId: target.id, targetAgentId: target.agentId, commentId },
            null,
            2,
          ),
        },
      ],
    };
  },
};

export const issueAgentsTools: ReadonlyArray<ToolDefinition> = [
  listIssueAgentsTool,
  getIssueAgentStatusTool,
  sendIssueAgentMessageTool,
];
