import "server-only";

import { z } from "zod";

import type { Actor } from "@/lib/api";
import { isApiError } from "@/lib/api";
import {
  CreateCommentSchema,
  type CommentDTO,
} from "@/lib/validations/comment-schema";
import {
  CreateIssueSchema,
  type IssueDTO,
} from "@/lib/validations/issue-schema";
import {
  ListProjectsQuerySchema,
  ProjectKeyField,
  type ProjectDTO,
} from "@/lib/validations/project-schema";
import { createIssueComment, listIssueComments } from "@/server/comments";
import { createIssue } from "@/server/issues";
import { getProjectByKey, listProjects } from "@/server/projects";

import { RpcError, RpcErrorCode } from "./protocol";

// MCP "content blocks" returned from a tool call. We only emit text blocks.
export type ToolContent = { type: "text"; text: string };
export type ToolResult = {
  content: ToolContent[];
  isError?: boolean;
};

export type ToolDefinition = {
  name: string;
  description: string;
  // JSON Schema for the tool's `arguments`. MCP clients feed this to the
  // model so it can produce well-typed calls.
  inputSchema: Record<string, unknown>;
  handler: (actor: Actor, args: unknown) => Promise<ToolResult>;
};

const ISSUE_STATUS_VALUES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "cancelled",
];
const ISSUE_PRIORITY_VALUES = [
  "no_priority",
  "urgent",
  "high",
  "medium",
  "low",
];

function textResult(text: string, opts?: { isError?: boolean }): ToolResult {
  return {
    content: [{ type: "text", text }],
    ...(opts?.isError ? { isError: true } : {}),
  };
}

function summarizeIssue(issue: IssueDTO): string {
  const desc = issue.description ? ` — ${issue.description.slice(0, 80)}` : "";
  return `Created issue ${issue.id}: "${issue.title}" [${issue.status}/${issue.priority}]${desc}`;
}

function summarizeComment(c: CommentDTO): string {
  const author =
    c.author.type === "agent" ? `agent ${c.author.name}` : c.author.name;
  return `[${c.createdAt}] ${author}: ${c.content}`;
}

function parseArgs<T>(
  toolName: string,
  schema: z.ZodType<T>,
  raw: unknown,
): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new RpcError(
      RpcErrorCode.INVALID_PARAMS,
      `Invalid arguments for ${toolName}`,
      result.error.issues,
    );
  }
  return result.data;
}

function summarizeProject(project: ProjectDTO): string {
  return `${project.key}: "${project.name}" (repo: ${project.repoPath})`;
}

const listProjectsTool: ToolDefinition = {
  name: "list_projects",
  description:
    "List all projects in the workspace. Returns each project's id, key, name, and repo path.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: {
        type: "integer",
        minimum: 1,
        default: 1,
        description: "Page number (1-indexed).",
      },
      pageSize: {
        type: "integer",
        minimum: 1,
        maximum: 100,
        default: 50,
        description: "Items per page.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const query = parseArgs("list_projects", ListProjectsQuerySchema, rawArgs);
    const result = await listProjects(query);
    const summary =
      result.items.length === 0
        ? "(no projects)"
        : result.items.map(summarizeProject).join("\n");
    return {
      content: [
        { type: "text", text: summary },
        {
          type: "text",
          text: JSON.stringify(
            { ...result, items: result.items },
            null,
            2,
          ),
        },
      ],
    };
  },
};

const GetProjectByKeyArgs = z.object({
  key: ProjectKeyField,
});

const getProjectByKeyTool: ToolDefinition = {
  name: "get_project_by_key",
  description:
    "Look up a project by its unique key (e.g. 'PROJ'). Returns full project details.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["key"],
    properties: {
      key: {
        type: "string",
        description:
          "Project key (2-10 uppercase letters/digits, e.g. 'PROJ').",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { key } = parseArgs("get_project_by_key", GetProjectByKeyArgs, rawArgs);
    const project = await getProjectByKey(key);
    return {
      content: [
        { type: "text", text: summarizeProject(project) },
        { type: "text", text: JSON.stringify(project, null, 2) },
      ],
    };
  },
};

const createIssueTool: ToolDefinition = {
  name: "create_issue",
  description:
    "Create a new issue in a project. Returns the created issue, including its id.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["projectId", "title"],
    properties: {
      projectId: {
        type: "string",
        format: "uuid",
        description: "ID of the project that will own the issue.",
      },
      title: {
        type: "string",
        minLength: 1,
        maxLength: 200,
        description: "Short, single-line title.",
      },
      description: {
        type: "string",
        maxLength: 50000,
        description:
          "Optional rich-text description. HTML is preserved; plain text is also accepted.",
      },
      status: {
        type: "string",
        enum: ISSUE_STATUS_VALUES,
        description: "Initial status. Defaults to 'backlog' if omitted.",
      },
      priority: {
        type: "string",
        enum: ISSUE_PRIORITY_VALUES,
        description: "Priority level. Defaults to 'no_priority' if omitted.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const input = parseArgs("create_issue", CreateIssueSchema, rawArgs);
    const issue = await createIssue(input);
    return {
      content: [
        { type: "text", text: summarizeIssue(issue) },
        { type: "text", text: JSON.stringify(issue, null, 2) },
      ],
    };
  },
};

const GetIssueCommentsArgs = z.object({
  issueId: z.string().uuid({ message: "issueId must be a UUID" }),
});

const getIssueCommentsTool: ToolDefinition = {
  name: "get_issue_comments",
  description:
    "List all comments on an issue, ordered chronologically. Includes author info and thread parent ids.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["issueId"],
    properties: {
      issueId: {
        type: "string",
        format: "uuid",
        description: "ID of the issue whose comments should be fetched.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { issueId } = parseArgs(
      "get_issue_comments",
      GetIssueCommentsArgs,
      rawArgs,
    );
    const comments = await listIssueComments(issueId);
    const summary =
      comments.length === 0
        ? "(no comments)"
        : comments.map(summarizeComment).join("\n");
    return {
      content: [
        { type: "text", text: summary },
        { type: "text", text: JSON.stringify(comments, null, 2) },
      ],
    };
  },
};

const AddIssueCommentArgs = z.object({
  issueId: z.string().uuid({ message: "issueId must be a UUID" }),
  content: CreateCommentSchema.shape.content,
  parentId: CreateCommentSchema.shape.parentId,
});

const addIssueCommentTool: ToolDefinition = {
  name: "add_issue_comment",
  description:
    "Post a new comment on an issue, authored by the API key owner. Optionally reply to a parent comment by passing its id.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["issueId", "content"],
    properties: {
      issueId: {
        type: "string",
        format: "uuid",
        description: "ID of the issue to comment on.",
      },
      content: {
        type: "string",
        minLength: 1,
        maxLength: 5000,
        description: "Comment body. Plain text or markdown.",
      },
      parentId: {
        type: "string",
        format: "uuid",
        description:
          "Optional parent comment id when replying. Replying to an agent comment forwards the reply into the same Claude Code session.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const input = parseArgs(
      "add_issue_comment",
      AddIssueCommentArgs,
      rawArgs,
    );
    const comment = await createIssueComment(input.issueId, actor.user.id, {
      content: input.content,
      ...(input.parentId ? { parentId: input.parentId } : {}),
    });
    return {
      content: [
        { type: "text", text: `Posted comment ${comment.id}` },
        { type: "text", text: JSON.stringify(comment, null, 2) },
      ],
    };
  },
};

export const TOOLS: ReadonlyArray<ToolDefinition> = [
  listProjectsTool,
  getProjectByKeyTool,
  createIssueTool,
  getIssueCommentsTool,
  addIssueCommentTool,
];

const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export type PublicTool = Omit<ToolDefinition, "handler">;

// Returns the visible tool catalog, optionally filtered to an agent's
// allowlist. Pass `actor` so agent-bound API keys see only the tools
// they were granted; user-bound keys see everything.
export function listTools(actor?: Actor): PublicTool[] {
  const allowed = actor?.agent?.allowedTools;
  const source = allowed
    ? TOOLS.filter((t) => allowed.includes(t.name))
    : TOOLS;
  return source.map(({ name, description, inputSchema }) => ({
    name,
    description,
    inputSchema,
  }));
}

// Run a tool by name. Domain errors (NOT_FOUND, validation failures from the
// service layer) are surfaced via `isError: true` so the model can recover
// without the JSON-RPC call itself "failing".
export async function callTool(
  actor: Actor,
  name: string,
  args: unknown,
): Promise<ToolResult> {
  const tool = TOOLS_BY_NAME.get(name);
  if (!tool) {
    throw new RpcError(
      RpcErrorCode.METHOD_NOT_FOUND,
      `Unknown tool: ${name}`,
    );
  }
  // Agent-bound keys may only invoke their allowlisted tools. Surface
  // the rejection as METHOD_NOT_FOUND so the model treats the tool as
  // simply unavailable rather than trying to retry with different args.
  const allowed = actor.agent?.allowedTools;
  if (allowed && !allowed.includes(name)) {
    throw new RpcError(
      RpcErrorCode.METHOD_NOT_FOUND,
      `Tool not available for this agent: ${name}`,
    );
  }
  try {
    return await tool.handler(actor, args);
  } catch (err) {
    if (err instanceof RpcError) throw err;
    if (isApiError(err)) {
      return textResult(`${err.code}: ${err.message}`, { isError: true });
    }
    const message = err instanceof Error ? err.message : "Unknown tool error";
    return textResult(message, { isError: true });
  }
}
