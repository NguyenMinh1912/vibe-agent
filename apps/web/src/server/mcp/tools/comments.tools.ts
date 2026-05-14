import "server-only";

import { z } from "zod";

import {
  CreateCommentSchema,
  type CommentDTO,
} from "@/lib/validations/comment-schema";
import {
  assertCanAccessComment,
  assertCanAccessIssue,
} from "@/server/auth/access";
import {
  createAgentIssueComment,
  createIssueComment,
  getCommentById,
  listIssueComments,
} from "@/server/comments";
import { findLatestAgentSessionByAgent } from "@/server/sessions/session.repository";

import { parseArgs } from "./helpers";
import type { ToolDefinition } from "./types";

function summarizeComment(c: CommentDTO): string {
  const author =
    c.author.type === "agent" ? `agent ${c.author.name}` : c.author.name;
  return `[${c.createdAt}] ${author}: ${c.content}`;
}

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
  async handler(actor, rawArgs) {
    const { issueId } = parseArgs(
      "get_issue_comments",
      GetIssueCommentsArgs,
      rawArgs,
    );
    await assertCanAccessIssue(actor.user.id, actor.user.role, issueId, "view");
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
  async handler(actor, rawArgs) {
    const { commentId } = parseArgs(
      "get_issue_comment",
      GetIssueCommentArgs,
      rawArgs,
    );
    await assertCanAccessComment(
      actor.user.id,
      actor.user.role,
      commentId,
      "view",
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
    await assertCanAccessIssue(
      actor.user.id,
      actor.user.role,
      input.issueId,
      "edit",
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

function renderQuestionBlock(
  item: AskUserQuestionItemT,
  idx: number,
  total: number,
): string {
  const heading =
    total > 1
      ? `**Q${idx + 1}: ${item.header}** — ${item.question}`
      : `**${item.header}** — ${item.question}`;
  const modeNote = item.multiSelect ? "_Select one or more._" : "_Select one._";
  const opts = item.options
    .map((o) =>
      o.description ? `- **${o.label}** — ${o.description}` : `- **${o.label}**`,
    )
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
              description:
                "2-4 mutually-exclusive (or combinable, if multiSelect) options.",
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
    await assertCanAccessIssue(
      actor.user.id,
      actor.user.role,
      input.issueId,
      "edit",
    );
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
        {
          type: "text",
          text: JSON.stringify(
            { commentId: comment.id, sessionId: session?.id ?? null },
            null,
            2,
          ),
        },
      ],
    };
  },
};

export const commentsTools: ReadonlyArray<ToolDefinition> = [
  getIssueCommentsTool,
  getIssueCommentTool,
  addIssueCommentTool,
  askUserQuestionTool,
];
