import "server-only";

import {
  CreateIssueSchema,
  type IssueDTO,
} from "@/lib/validations/issue-schema";
import { createIssue } from "@/server/issues";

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

function summarizeIssue(issue: IssueDTO): string {
  const desc = issue.description ? ` — ${issue.description.slice(0, 80)}` : "";
  return `Created issue ${issue.id}: "${issue.title}" [${issue.status}/${issue.priority}]${desc}`;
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

export const issuesTools: ReadonlyArray<ToolDefinition> = [createIssueTool];
