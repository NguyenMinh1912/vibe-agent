import "server-only";

import { z } from "zod";

import {
  CreateIssueSchema,
  UpdateIssueSchema,
  type IssueDTO,
} from "@/lib/validations/issue-schema";
import {
  assertCanAccessIssue,
  assertCanAccessProject,
} from "@/server/auth/access";
import { createIssue, getIssueById, listIssues, updateIssue } from "@/server/issues";

import { parseArgs } from "./helpers";
import type { ToolDefinition } from "./types";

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

function summarizeIssue(issue: IssueDTO, verb: "Created" | "Updated"): string {
  const desc = issue.description ? ` — ${issue.description.slice(0, 80)}` : "";
  return `${verb} issue ${issue.id}: "${issue.title}" [${issue.status}/${issue.priority}]${desc}`;
}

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
  async handler(actor, rawArgs) {
    const input = parseArgs("create_issue", CreateIssueSchema, rawArgs);
    await assertCanAccessProject(
      actor.user.id,
      actor.user.role,
      input.projectId,
      "edit",
    );
    const issue = await createIssue(input);
    return {
      content: [
        { type: "text", text: summarizeIssue(issue, "Created") },
        { type: "text", text: JSON.stringify(issue, null, 2) },
      ],
    };
  },
};

const UpdateIssueArgs = UpdateIssueSchema.and(
  z.object({ issueId: z.string().uuid({ message: "issueId must be a UUID" }) }),
);

const updateIssueTool: ToolDefinition = {
  name: "update_issue",
  description:
    "Update fields on an existing issue. Only provided fields change. Pass `description: null`, `typeId: null`, or `parentIssueId: null` to clear those fields.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["issueId"],
    properties: {
      issueId: {
        type: "string",
        format: "uuid",
        description: "ID of the issue to update.",
      },
      title: {
        type: "string",
        minLength: 1,
        maxLength: 200,
        description: "New title.",
      },
      description: {
        type: ["string", "null"],
        maxLength: 50000,
        description: "New description, or null to clear.",
      },
      status: {
        type: "string",
        enum: ISSUE_STATUS_VALUES,
      },
      priority: {
        type: "string",
        enum: ISSUE_PRIORITY_VALUES,
      },
      typeId: {
        type: ["string", "null"],
        format: "uuid",
        description: "Issue type id, or null to clear.",
      },
      parentIssueId: {
        type: ["string", "null"],
        format: "uuid",
        description:
          "Parent issue id, or null to detach. Must belong to the same project and not create a cycle.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const { issueId, ...patch } = parseArgs(
      "update_issue",
      UpdateIssueArgs,
      rawArgs,
    );
    await assertCanAccessIssue(actor.user.id, actor.user.role, issueId, "edit");
    const issue = await updateIssue(issueId, patch);
    return {
      content: [
        { type: "text", text: summarizeIssue(issue, "Updated") },
        { type: "text", text: JSON.stringify(issue, null, 2) },
      ],
    };
  },
};

const CreateSubIssueArgs = z.object({
  parentIssueId: z
    .string()
    .uuid({ message: "parentIssueId must be a UUID" }),
  title: z.string().trim().min(1, { message: "Title is required" }).max(200),
  description: z.string().trim().max(50_000).optional(),
  status: z
    .enum([
      "backlog",
      "todo",
      "in_progress",
      "in_review",
      "done",
      "cancelled",
    ])
    .optional(),
  priority: z
    .enum(["no_priority", "urgent", "high", "medium", "low"])
    .optional(),
  typeId: z.string().uuid().optional(),
});

const createSubIssueTool: ToolDefinition = {
  name: "create_sub_issue",
  description:
    "Create a child issue (sub-issue) under an existing parent issue. The new sub-issue inherits the parent's project. Returns the created sub-issue.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["parentIssueId", "title"],
    properties: {
      parentIssueId: {
        type: "string",
        format: "uuid",
        description: "ID of the parent issue. The sub-issue will be created in the parent's project.",
      },
      title: {
        type: "string",
        minLength: 1,
        maxLength: 200,
        description: "Short, single-line title for the sub-issue.",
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
      typeId: {
        type: "string",
        format: "uuid",
        description: "Optional issue type id.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const input = parseArgs("create_sub_issue", CreateSubIssueArgs, rawArgs);
    await assertCanAccessIssue(
      actor.user.id,
      actor.user.role,
      input.parentIssueId,
      "edit",
    );
    const parent = await getIssueById(input.parentIssueId);
    const issue = await createIssue({
      projectId: parent.projectId,
      title: input.title,
      parentIssueId: input.parentIssueId,
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.typeId !== undefined ? { typeId: input.typeId } : {}),
    });
    return {
      content: [
        { type: "text", text: summarizeIssue(issue, "Created") },
        { type: "text", text: JSON.stringify(issue, null, 2) },
      ],
    };
  },
};

const ListSubIssuesArgs = z.object({
  parentIssueId: z
    .string()
    .uuid({ message: "parentIssueId must be a UUID" }),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

const listSubIssuesTool: ToolDefinition = {
  name: "list_sub_issues",
  description:
    "List direct children (sub-issues) of an issue. Paginated; defaults to page 1 with 20 items.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["parentIssueId"],
    properties: {
      parentIssueId: {
        type: "string",
        format: "uuid",
        description: "ID of the parent issue whose sub-issues should be listed.",
      },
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
  async handler(actor, rawArgs) {
    const input = parseArgs("list_sub_issues", ListSubIssuesArgs, rawArgs);
    await assertCanAccessIssue(
      actor.user.id,
      actor.user.role,
      input.parentIssueId,
      "view",
    );
    const parent = await getIssueById(input.parentIssueId);
    const result = await listIssues({
      projectId: parent.projectId,
      parentIssueId: input.parentIssueId,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 20,
    });
    const summary =
      result.items.length === 0
        ? "(no sub-issues)"
        : result.items
            .map(
              (i) =>
                `${i.key} ${i.id}: "${i.title}" [${i.status}/${i.priority}]`,
            )
            .join("\n");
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

export const issuesTools: ReadonlyArray<ToolDefinition> = [
  createIssueTool,
  updateIssueTool,
  createSubIssueTool,
  listSubIssuesTool,
];
