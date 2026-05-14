import "server-only";

import { z } from "zod";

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
import { getIssueById } from "@/server/issues";

import { RpcError, RpcErrorCode } from "../protocol";
import { parseArgs } from "./helpers";
import type { ToolDefinition } from "./types";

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
  async handler(actor, rawArgs) {
    const { issueId } = parseArgs("list_issue_docs", ListIssueDocsArgs, rawArgs);
    await assertCanAccessIssue(actor.user.id, actor.user.role, issueId, "view");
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
  async handler(actor, rawArgs) {
    const { docId } = parseArgs("get_issue_doc", GetIssueDocArgs, rawArgs);
    await assertCanAccessDocument(actor.user.id, actor.user.role, docId, "view");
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
  async handler(actor, rawArgs) {
    const input = parseArgs("create_issue_doc", CreateIssueDocArgs, rawArgs);
    await assertCanAccessIssue(
      actor.user.id,
      actor.user.role,
      input.issueId,
      "edit",
    );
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
  async handler(actor, rawArgs) {
    const input = parseArgs("update_issue_doc", UpdateIssueDocArgs, rawArgs);
    await assertCanAccessDocument(
      actor.user.id,
      actor.user.role,
      input.docId,
      "edit",
    );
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

export const documentsTools: ReadonlyArray<ToolDefinition> = [
  listIssueDocsTool,
  getIssueDocTool,
  createIssueDocTool,
  updateIssueDocTool,
];
