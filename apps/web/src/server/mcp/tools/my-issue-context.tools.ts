import "server-only";

import { z } from "zod";

import type { Actor } from "@/lib/api";
import {
  DocumentTypeSchema,
  type DocumentDTO,
} from "@/lib/validations/document-schema";
import {
  assertCanAccessDocument,
  assertCanAccessIssue,
} from "@/server/auth/access";
import {
  createDocument,
  getDocumentById,
  listDocuments,
  updateDocument,
} from "@/server/documents";

import { RpcError, RpcErrorCode } from "../protocol";
import { parseArgs, textResult } from "./helpers";
import type { ToolDefinition, ToolResult } from "./types";

// Agent context docs live in their own issue-scoped namespace, separate from
// the human-facing `issue` docs. linkId is always the issue id.
const LINK_ENTITY = "agent_issue_docs" as const;

function summarizeContextDoc(doc: DocumentDTO): string {
  const size = doc.content?.length ?? 0;
  const parent = doc.parentId ? ` parent=${doc.parentId}` : "";
  return `Context ${doc.id} [${doc.type}]: "${doc.title}" (${size} chars)${parent}`;
}

// Resolve the issue and owning agent the caller is running against, or return
// an `isError` result the handler can short-circuit on. Mirrors the no-context
// handling in `get_current_session_context`.
function requireSessionIssue(
  actor: Actor,
): { issueId: string; agentId: string } | { error: ToolResult } {
  const ctx = actor.sessionContext;
  if (!ctx) {
    return {
      error: textResult(
        "No session context: the *_my_issue_context tools are only available when called from inside a vibe-agent session.",
        { isError: true },
      ),
    };
  }
  return { issueId: ctx.issueId, agentId: ctx.agentId };
}

// Fetch an agent context doc and assert it is THIS agent's context doc for the
// calling session's issue. Guards against reaching another issue's — or
// another agent's — context via a guessed docId.
async function loadOwnContextDoc(
  actor: Actor,
  issueId: string,
  agentId: string,
  docId: string,
  level: "view" | "edit",
): Promise<DocumentDTO> {
  await assertCanAccessDocument(actor.user.id, actor.user.role, docId, level);
  const doc = await getDocumentById(docId);
  if (
    doc.linkEntity !== LINK_ENTITY ||
    doc.linkId !== issueId ||
    doc.metadata?.ownerAgentId !== agentId
  ) {
    throw new RpcError(
      RpcErrorCode.INVALID_PARAMS,
      `Document ${docId} is not one of your context docs for the current issue.`,
    );
  }
  return doc;
}

const listMyIssueContextTool: ToolDefinition = {
  name: "list_my_issue_context",
  description:
    "List the calling agent's own context docs for the issue it is currently running against. Returns doc id, title, type, parent id and content length for each. Use `read_my_issue_context` to fetch the full body. Only available from inside a vibe-agent session.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {},
  },
  async handler(actor) {
    const resolved = requireSessionIssue(actor);
    if ("error" in resolved) return resolved.error;
    const { issueId, agentId } = resolved;
    await assertCanAccessIssue(actor.user.id, actor.user.role, issueId, "view");
    const docs = await listDocuments({
      linkEntity: LINK_ENTITY,
      linkId: issueId,
      ownerAgentId: agentId,
    });
    const summary =
      docs.length === 0
        ? "(no context docs)"
        : docs.map(summarizeContextDoc).join("\n");
    return {
      content: [
        { type: "text", text: summary },
        { type: "text", text: JSON.stringify(docs, null, 2) },
      ],
    };
  },
};

const ReadMyIssueContextArgs = z.object({
  docId: z.string().uuid({ message: "docId must be a UUID" }),
});

const readMyIssueContextTool: ToolDefinition = {
  name: "read_my_issue_context",
  description:
    "Read a single agent context doc (full content) for the current issue. Errors if the doc isn't one of the calling agent's context docs for the issue it is running against.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["docId"],
    properties: {
      docId: {
        type: "string",
        format: "uuid",
        description: "ID of the context doc to read.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const resolved = requireSessionIssue(actor);
    if ("error" in resolved) return resolved.error;
    const { docId } = parseArgs(
      "read_my_issue_context",
      ReadMyIssueContextArgs,
      rawArgs,
    );
    const doc = await loadOwnContextDoc(
      actor,
      resolved.issueId,
      resolved.agentId,
      docId,
      "view",
    );
    return {
      content: [
        { type: "text", text: summarizeContextDoc(doc) },
        { type: "text", text: JSON.stringify(doc, null, 2) },
      ],
    };
  },
};

const CreateMyIssueContextArgs = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(2_000_000).optional(),
  type: DocumentTypeSchema.optional(),
  parentId: z.string().uuid().optional(),
});

const createMyIssueContextTool: ToolDefinition = {
  name: "create_my_issue_context",
  description:
    "Create a new agent context doc for the issue the calling agent is running against. Defaults to markdown ('md'). Optionally nest under an existing context doc via `parentId`. Only available from inside a vibe-agent session.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["title"],
    properties: {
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
          "Optional parent context doc id to nest under. Must already belong to the same issue's agent context.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const resolved = requireSessionIssue(actor);
    if ("error" in resolved) return resolved.error;
    const { issueId, agentId } = resolved;
    const input = parseArgs(
      "create_my_issue_context",
      CreateMyIssueContextArgs,
      rawArgs,
    );
    await assertCanAccessIssue(actor.user.id, actor.user.role, issueId, "edit");
    // A nested doc's parent must itself be one of this agent's context docs.
    if (input.parentId !== undefined) {
      await loadOwnContextDoc(actor, issueId, agentId, input.parentId, "edit");
    }
    const doc = await createDocument({
      linkEntity: LINK_ENTITY,
      linkId: issueId,
      metadata: { ownerAgentId: agentId },
      title: input.title,
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
    });
    return {
      content: [
        { type: "text", text: `Created ${summarizeContextDoc(doc)}` },
        { type: "text", text: JSON.stringify(doc, null, 2) },
      ],
    };
  },
};

const UpdateMyIssueContextArgs = z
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

const updateMyIssueContextTool: ToolDefinition = {
  name: "update_my_issue_context",
  description:
    "Update fields on one of the calling agent's context docs for the current issue. Only provided fields change. Pass `content: null` or `parentId: null` to clear those fields.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["docId"],
    properties: {
      docId: {
        type: "string",
        format: "uuid",
        description: "ID of the context doc to update.",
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
          "Parent context doc id, or null to detach. Must belong to the same issue's agent context.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const resolved = requireSessionIssue(actor);
    if ("error" in resolved) return resolved.error;
    const { issueId, agentId } = resolved;
    const input = parseArgs(
      "update_my_issue_context",
      UpdateMyIssueContextArgs,
      rawArgs,
    );
    // Assert the target doc is one of this agent's context docs for the issue.
    await loadOwnContextDoc(actor, issueId, agentId, input.docId, "edit");
    // A reparent target must also be one of this agent's context docs.
    if (input.parentId) {
      await loadOwnContextDoc(actor, issueId, agentId, input.parentId, "edit");
    }
    const doc = await updateDocument(input.docId, {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
    });
    return {
      content: [
        { type: "text", text: `Updated ${summarizeContextDoc(doc)}` },
        { type: "text", text: JSON.stringify(doc, null, 2) },
      ],
    };
  },
};

export const myIssueContextTools: ReadonlyArray<ToolDefinition> = [
  listMyIssueContextTool,
  readMyIssueContextTool,
  createMyIssueContextTool,
  updateMyIssueContextTool,
];
