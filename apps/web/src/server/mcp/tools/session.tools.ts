import "server-only";

import { textResult } from "./helpers";
import type { ToolDefinition } from "./types";

const getCurrentSessionContextTool: ToolDefinition = {
  name: "get_current_session_context",
  description:
    "Return the vibe session, issue, and project that the calling agent is currently running against. Only available when the MCP request was made from inside an active vibe-agent session (i.e. via the launcher-rendered .mcp.json). Returns sessionId, issueId, projectId, issueKey, and projectKey.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {},
  },
  async handler(actor) {
    const ctx = actor.sessionContext;
    if (!ctx) {
      return textResult(
        "No session context: this tool is only available when called from inside a vibe-agent session.",
        { isError: true },
      );
    }
    return {
      content: [
        {
          type: "text",
          text: `Session ${ctx.sessionId} on ${ctx.issueKey} (project ${ctx.projectKey})`,
        },
        { type: "text", text: JSON.stringify(ctx, null, 2) },
      ],
    };
  },
};

export const sessionTools: ReadonlyArray<ToolDefinition> = [
  getCurrentSessionContextTool,
];
