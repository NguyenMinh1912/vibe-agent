import { z } from "zod";

const MAX_DOC_BYTES = 2_000_000;

export const DocumentTypeSchema = z.enum(["md", "json", "html"]);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const DocumentLinkEntitySchema = z.enum([
  "project",
  "issue",
  "document",
  "agent_issue_docs",
]);
export type DocumentLinkEntity = z.infer<typeof DocumentLinkEntitySchema>;

const TitleField = z.string().trim().min(1).max(200);
const ContentField = z.string().max(MAX_DOC_BYTES);

export const CreateDocumentSchema = z.object({
  type: DocumentTypeSchema.optional(),
  linkEntity: DocumentLinkEntitySchema,
  linkId: z.string().uuid(),
  parentId: z.string().uuid().nullable().optional(),
  // Owning agent for per-agent private docs. Null/omitted for shared docs.
  ownerAgentId: z.string().uuid().nullable().optional(),
  title: TitleField,
  content: ContentField.nullable().optional(),
});
export type CreateDocumentInput = z.infer<typeof CreateDocumentSchema>;

export const UpdateDocumentSchema = z
  .object({
    type: DocumentTypeSchema.optional(),
    parentId: z.string().uuid().nullable().optional(),
    title: TitleField.optional(),
    content: ContentField.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateDocumentInput = z.infer<typeof UpdateDocumentSchema>;

export const ListDocumentsQuerySchema = z.object({
  linkEntity: DocumentLinkEntitySchema,
  linkId: z.string().uuid(),
  // Optional filter: restrict to docs owned by a specific agent.
  ownerAgentId: z.string().uuid().optional(),
});
export type ListDocumentsQuery = z.infer<typeof ListDocumentsQuerySchema>;

export type DocumentDTO = {
  id: string;
  type: DocumentType;
  linkEntity: DocumentLinkEntity;
  linkId: string;
  parentId: string | null;
  ownerAgentId: string | null;
  title: string;
  content: string | null;
  createdAt: string;
  updatedAt: string;
};
