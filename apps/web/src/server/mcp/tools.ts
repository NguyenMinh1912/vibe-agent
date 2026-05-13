import "server-only";

import { z } from "zod";

import type { Actor } from "@/lib/api";
import { isApiError } from "@/lib/api";
import {
  AgentExecutionModeSchema,
  CreateAgentSchema,
  ListAgentsQuerySchema,
  UpdateAgentSchema,
  type AgentDTO,
} from "@/lib/validations/agent-schema";
import {
  CreateCommentSchema,
  type CommentDTO,
} from "@/lib/validations/comment-schema";
import {
  DocumentTypeSchema,
  type DocumentDTO,
} from "@/lib/validations/document-schema";
import {
  CreateIssueSchema,
  type IssueDTO,
} from "@/lib/validations/issue-schema";
import {
  ListProjectsQuerySchema,
  ProjectKeyField,
  type ProjectDTO,
} from "@/lib/validations/project-schema";
import {
  createAgent,
  getAgentById,
  listAgents,
  updateAgent,
} from "@/server/agents";
import {
  createAgentIssueComment,
  createIssueComment,
  getCommentById,
  listIssueComments,
} from "@/server/comments";
import {
  createDocument,
  getDocumentById,
  listDocuments,
  updateDocument,
} from "@/server/documents";
import { createIssue, getIssueById } from "@/server/issues";
import { getProjectByKey, listProjects } from "@/server/projects";
import { findLatestAgentSessionByAgent } from "@/server/sessions/session.repository";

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

const AGENT_EXECUTION_MODE_VALUES = AgentExecutionModeSchema.options;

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

function summarizeAgent(agent: AgentDTO): string {
  return `Agent ${agent.id}: "${agent.name}" provider=${agent.aiProviderId} model=${agent.model} mode=${agent.executionMode}`;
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

const GetIssueCommentArgs = z.object({
  commentId: z.string().uuid({ message: "commentId must be a UUID" }),
});

const getIssueCommentTool: ToolDefinition = {
  name: "get_issue_comment",
  description:
    "Fetch a single issue comment by id. Returns the comment content, author, and thread parent id.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["commentId"],
    properties: {
      commentId: {
        type: "string",
        format: "uuid",
        description: "ID of the comment to fetch.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { commentId } = parseArgs(
      "get_issue_comment",
      GetIssueCommentArgs,
      rawArgs,
    );
    const comment = await getCommentById(commentId);
    return {
      content: [
        { type: "text", text: summarizeComment(comment) },
        { type: "text", text: JSON.stringify(comment, null, 2) },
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

const AskUserQuestionOption = z.object({
  label: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
});

const AskUserQuestionItem = z.object({
  question: z.string().trim().min(1).max(1000),
  header: z.string().trim().min(1).max(12),
  multiSelect: z.boolean(),
  options: z.array(AskUserQuestionOption).min(2).max(4),
});

const AskUserQuestionArgs = z.object({
  issueId: z.string().uuid({ message: "issueId must be a UUID" }),
  questions: z.array(AskUserQuestionItem).min(1).max(4),
});

type AskUserQuestionItemT = z.infer<typeof AskUserQuestionItem>;

function renderQuestionBlock(item: AskUserQuestionItemT, idx: number, total: number): string {
  const heading = total > 1 ? `**Q${idx + 1}: ${item.header}** — ${item.question}` : `**${item.header}** — ${item.question}`;
  const modeNote = item.multiSelect ? "_Select one or more._" : "_Select one._";
  const opts = item.options
    .map((o) => (o.description ? `- **${o.label}** — ${o.description}` : `- **${o.label}**`))
    .join("\n");
  return `${heading}\n${modeNote}\n${opts}`;
}

function renderQuestionsComment(items: AskUserQuestionItemT[]): string {
  const body = items
    .map((item, idx) => renderQuestionBlock(item, idx, items.length))
    .join("\n\n");
  return `${body}\n\n_Reply to this comment with your answer; the agent will pick up the reply when its current turn ends._`;
}

const askUserQuestionTool: ToolDefinition = {
  name: "ask_user_question",
  description:
    "Ask the user one to four multiple-choice questions by posting them as a comment on the issue. The agent should end its turn after calling this; the user's reply to the comment is forwarded back into this Claude Code session so the next turn can read the answer. Use this when you genuinely need user input to proceed and cannot make the decision yourself.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["issueId", "questions"],
    properties: {
      issueId: {
        type: "string",
        format: "uuid",
        description: "ID of the issue the question pertains to.",
      },
      questions: {
        type: "array",
        minItems: 1,
        maxItems: 4,
        description: "1-4 questions to ask in a single comment.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["question", "header", "multiSelect", "options"],
          properties: {
            question: {
              type: "string",
              minLength: 1,
              maxLength: 1000,
              description: "The complete question to ask the user.",
            },
            header: {
              type: "string",
              minLength: 1,
              maxLength: 12,
              description: "Short label/chip for this question (max 12 chars).",
            },
            multiSelect: {
              type: "boolean",
              description:
                "True if multiple options may be chosen; false for a single choice.",
            },
            options: {
              type: "array",
              minItems: 2,
              maxItems: 4,
              description: "2-4 mutually-exclusive (or combinable, if multiSelect) options.",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["label"],
                properties: {
                  label: {
                    type: "string",
                    minLength: 1,
                    maxLength: 80,
                    description: "Short display text for the option.",
                  },
                  description: {
                    type: "string",
                    maxLength: 500,
                    description: "Optional explanation of what this option means.",
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  async handler(actor, rawArgs) {
    const input = parseArgs("ask_user_question", AskUserQuestionArgs, rawArgs);
    // Tie the comment to the calling agent's most recent session on this
    // issue so the existing reply-forwarding flow routes the user's
    // answer back into that Claude Code run. User-bound keys (no agent)
    // post a sessionless comment — the question is still visible, but
    // replies won't auto-forward.
    const agentId = actor.agent?.id ?? null;
    const session = agentId
      ? await findLatestAgentSessionByAgent(input.issueId, agentId)
      : null;
    // Markdown `content` is the fallback view for clients that don't
    // know about agent_question_comment; the structured `data` payload
    // drives the interactive picker in the issue-detail UI.
    const content = renderQuestionsComment(input.questions);
    const data = JSON.stringify({ questions: input.questions });
    const comment = await createAgentIssueComment(
      input.issueId,
      agentId,
      session?.id ?? null,
      content,
      null,
      { type: "agent_question_comment", data },
    );
    const status = session
      ? "Question posted. End your turn — the user's reply to this comment will be forwarded back into this session as the next message."
      : "Question posted. No active agent session is linked, so the user's reply will not auto-forward; check the comment thread for the answer.";
    return {
      content: [
        { type: "text", text: status },
        { type: "text", text: JSON.stringify({ commentId: comment.id, sessionId: session?.id ?? null }, null, 2) },
      ],
    };
  },
};

const listAgentsTool: ToolDefinition = {
  name: "list_agents",
  description:
    "List configured agents in this workspace, paginated. Each agent represents a Claude Code persona (name, provider, model, execution mode, prompt template).",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: {
        type: "integer",
        minimum: 1,
        description: "1-based page number. Defaults to 1.",
      },
      pageSize: {
        type: "integer",
        minimum: 1,
        maximum: 100,
        description: "Items per page (max 100). Defaults to 20.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const query = parseArgs(
      "list_agents",
      ListAgentsQuerySchema,
      rawArgs ?? {},
    );
    const result = await listAgents(query);
    const summary =
      result.items.length === 0
        ? "(no agents)"
        : result.items.map(summarizeAgent).join("\n");
    return {
      content: [
        {
          type: "text",
          text: `${summary}\nPage ${result.page} • size ${result.pageSize} • total ${result.total}`,
        },
        { type: "text", text: JSON.stringify(result, null, 2) },
      ],
    };
  },
};

const GetAgentArgs = z.object({
  agentId: z.string().uuid({ message: "agentId must be a UUID" }),
});

const getAgentTool: ToolDefinition = {
  name: "get_agent",
  description:
    "Fetch a single agent by id. Returns its name, provider, model, execution mode, and prompt template.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["agentId"],
    properties: {
      agentId: {
        type: "string",
        format: "uuid",
        description: "ID of the agent to fetch.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { agentId } = parseArgs("get_agent", GetAgentArgs, rawArgs);
    const agent = await getAgentById(agentId);
    return {
      content: [
        { type: "text", text: summarizeAgent(agent) },
        { type: "text", text: JSON.stringify(agent, null, 2) },
      ],
    };
  },
};

const createAgentTool: ToolDefinition = {
  name: "create_agent",
  description:
    "Create a new agent. The model must be one of the models configured on the chosen AI provider.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["name", "aiProviderId", "model", "executionMode"],
    properties: {
      name: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        description:
          "Agent display name. Used as the @mention handle in comments (case-insensitive).",
      },
      aiProviderId: {
        type: "string",
        format: "uuid",
        description: "ID of the AI provider this agent runs on.",
      },
      model: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        description:
          "Model name. Must match one of the models on the chosen provider.",
      },
      executionMode: {
        type: "string",
        enum: [...AGENT_EXECUTION_MODE_VALUES],
        description:
          "How the agent runs: 'plan' (read-only planning), 'execute' (writes/edits), 'ask' (interactive Q&A).",
      },
      promptTemplate: {
        type: "string",
        maxLength: 10000,
        description:
          "Optional default system prompt template the agent runs with.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const input = parseArgs("create_agent", CreateAgentSchema, rawArgs);
    const agent = await createAgent(input, actor.user.id);
    return {
      content: [
        { type: "text", text: summarizeAgent(agent) },
        { type: "text", text: JSON.stringify(agent, null, 2) },
      ],
    };
  },
};

const UpdateAgentArgs = z.object({
  agentId: z.string().uuid({ message: "agentId must be a UUID" }),
  patch: UpdateAgentSchema,
});

const updateAgentTool: ToolDefinition = {
  name: "update_agent",
  description:
    "Update fields on an existing agent. Only the fields provided in `patch` are changed; at least one field is required.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["agentId", "patch"],
    properties: {
      agentId: {
        type: "string",
        format: "uuid",
        description: "ID of the agent to update.",
      },
      patch: {
        type: "object",
        additionalProperties: false,
        minProperties: 1,
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100 },
          aiProviderId: { type: "string", format: "uuid" },
          model: { type: "string", minLength: 1, maxLength: 100 },
          executionMode: {
            type: "string",
            enum: [...AGENT_EXECUTION_MODE_VALUES],
          },
          promptTemplate: {
            type: "string",
            minLength: 1,
            maxLength: 10000,
          },
        },
        description:
          "Partial update. Provide only the fields you want to change.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { agentId, patch } = parseArgs(
      "update_agent",
      UpdateAgentArgs,
      rawArgs,
    );
    const agent = await updateAgent(agentId, patch);
    return {
      content: [
        { type: "text", text: summarizeAgent(agent) },
        { type: "text", text: JSON.stringify(agent, null, 2) },
      ],
    };
  },
};

function summarizeIssueDoc(doc: DocumentDTO): string {
  const size = doc.content?.length ?? 0;
  const parent = doc.parentId ? ` parent=${doc.parentId}` : "";
  return `Doc ${doc.id} [${doc.type}]: "${doc.title}" (${size} chars)${parent}`;
}

const ListIssueDocsArgs = z.object({
  issueId: z.string().uuid({ message: "issueId must be a UUID" }),
});

const listIssueDocsTool: ToolDefinition = {
  name: "list_issue_docs",
  description:
    "List all docs attached to an issue. Returns doc id, title, type, parent id and content length for each. Use `get_issue_doc` to fetch the full body.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["issueId"],
    properties: {
      issueId: {
        type: "string",
        format: "uuid",
        description: "ID of the issue whose docs should be listed.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { issueId } = parseArgs("list_issue_docs", ListIssueDocsArgs, rawArgs);
    // Surface a friendly NOT_FOUND if the issue doesn't exist instead of
    // returning an empty list, which would be ambiguous.
    await getIssueById(issueId);
    const docs = await listDocuments({ linkEntity: "issue", linkId: issueId });
    const summary =
      docs.length === 0 ? "(no docs)" : docs.map(summarizeIssueDoc).join("\n");
    return {
      content: [
        { type: "text", text: summary },
        { type: "text", text: JSON.stringify(docs, null, 2) },
      ],
    };
  },
};

const GetIssueDocArgs = z.object({
  docId: z.string().uuid({ message: "docId must be a UUID" }),
});

const getIssueDocTool: ToolDefinition = {
  name: "get_issue_doc",
  description:
    "Fetch a single issue doc by id, including its full content. Errors if the doc isn't attached to an issue.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["docId"],
    properties: {
      docId: {
        type: "string",
        format: "uuid",
        description: "ID of the issue doc to fetch.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { docId } = parseArgs("get_issue_doc", GetIssueDocArgs, rawArgs);
    const doc = await getDocumentById(docId);
    if (doc.linkEntity !== "issue") {
      throw new RpcError(
        RpcErrorCode.INVALID_PARAMS,
        `Document ${docId} is not an issue doc (linkEntity=${doc.linkEntity})`,
      );
    }
    return {
      content: [
        { type: "text", text: summarizeIssueDoc(doc) },
        { type: "text", text: JSON.stringify(doc, null, 2) },
      ],
    };
  },
};

const CreateIssueDocArgs = z.object({
  issueId: z.string().uuid({ message: "issueId must be a UUID" }),
  title: z.string().trim().min(1).max(200),
  content: z.string().max(2_000_000).optional(),
  type: DocumentTypeSchema.optional(),
  parentId: z.string().uuid().optional(),
});

const createIssueDocTool: ToolDefinition = {
  name: "create_issue_doc",
  description:
    "Create a new doc attached to an issue. Defaults to markdown ('md'). Optionally nest the new doc under an existing issue doc by passing its id as `parentId`.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["issueId", "title"],
    properties: {
      issueId: {
        type: "string",
        format: "uuid",
        description: "ID of the issue this doc belongs to.",
      },
      title: {
        type: "string",
        minLength: 1,
        maxLength: 200,
        description: "Doc title (single line, trimmed).",
      },
      content: {
        type: "string",
        maxLength: 2_000_000,
        description: "Optional doc body. Plain text, markdown, JSON, or HTML.",
      },
      type: {
        type: "string",
        enum: [...DocumentTypeSchema.options],
        description: "Doc content type. Defaults to 'md' if omitted.",
      },
      parentId: {
        type: "string",
        format: "uuid",
        description:
          "Optional parent doc id to nest under. Must already belong to the same issue.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const input = parseArgs("create_issue_doc", CreateIssueDocArgs, rawArgs);
    await getIssueById(input.issueId);
    const doc = await createDocument({
      linkEntity: "issue",
      linkId: input.issueId,
      title: input.title,
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
    });
    return {
      content: [
        { type: "text", text: `Created ${summarizeIssueDoc(doc)}` },
        { type: "text", text: JSON.stringify(doc, null, 2) },
      ],
    };
  },
};

const UpdateIssueDocArgs = z
  .object({
    docId: z.string().uuid({ message: "docId must be a UUID" }),
    title: z.string().trim().min(1).max(200).optional(),
    content: z.string().max(2_000_000).nullable().optional(),
    type: DocumentTypeSchema.optional(),
    parentId: z.string().uuid().nullable().optional(),
  })
  .refine(
    (v) =>
      v.title !== undefined ||
      v.content !== undefined ||
      v.type !== undefined ||
      v.parentId !== undefined,
    { message: "At least one of title, content, type, or parentId is required" },
  );

const updateIssueDocTool: ToolDefinition = {
  name: "update_issue_doc",
  description:
    "Update fields on an existing issue doc. Only provided fields change. Pass `content: null` or `parentId: null` to clear those fields.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["docId"],
    properties: {
      docId: {
        type: "string",
        format: "uuid",
        description: "ID of the issue doc to update.",
      },
      title: { type: "string", minLength: 1, maxLength: 200 },
      content: {
        type: ["string", "null"],
        maxLength: 2_000_000,
        description: "New doc body, or null to clear.",
      },
      type: {
        type: "string",
        enum: [...DocumentTypeSchema.options],
      },
      parentId: {
        type: ["string", "null"],
        format: "uuid",
        description:
          "Parent doc id, or null to detach. Must belong to the same issue.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const input = parseArgs("update_issue_doc", UpdateIssueDocArgs, rawArgs);
    const existing = await getDocumentById(input.docId);
    if (existing.linkEntity !== "issue") {
      throw new RpcError(
        RpcErrorCode.INVALID_PARAMS,
        `Document ${input.docId} is not an issue doc (linkEntity=${existing.linkEntity})`,
      );
    }
    const doc = await updateDocument(input.docId, {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
    });
    return {
      content: [
        { type: "text", text: `Updated ${summarizeIssueDoc(doc)}` },
        { type: "text", text: JSON.stringify(doc, null, 2) },
      ],
    };
  },
};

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

export const TOOLS: ReadonlyArray<ToolDefinition> = [
  listProjectsTool,
  getProjectByKeyTool,
  createIssueTool,
  getIssueCommentsTool,
  getIssueCommentTool,
  addIssueCommentTool,
  askUserQuestionTool,
  listIssueDocsTool,
  getIssueDocTool,
  createIssueDocTool,
  updateIssueDocTool,
  listAgentsTool,
  getAgentTool,
  createAgentTool,
  updateAgentTool,
  getCurrentSessionContextTool,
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
