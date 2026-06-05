import "server-only";

import { randomUUID } from "node:crypto";

import { ApiError } from "@/lib/api";
import type { UploadAttachment } from "@/lib/db/schema/upload-attachments";
import {
  isAllowedUploadMime,
  MAX_UPLOAD_BYTES,
  type UploadDTO,
  UPLOAD_EXT_BY_MIME,
} from "@/lib/validations/upload-schema";

import {
  findUploadById,
  insertUpload,
  linkUploadsToComment,
  linkUploadsToIssue,
  listUploadsByComment,
  listUploadsByCommentIds,
} from "./upload.repository";
import { readUploadBytes, writeUploadBytes } from "./storage";

function toDTO(row: UploadAttachment): UploadDTO {
  return {
    id: row.id,
    url: `/api/v1/uploads/${row.id}`,
    filename: row.filename,
    mime: row.mime,
    size: row.sizeBytes,
  };
}

export async function createUpload(input: {
  userId: string;
  filename: string;
  mime: string;
  bytes: Buffer;
}): Promise<UploadDTO> {
  if (!isAllowedUploadMime(input.mime)) {
    throw ApiError.unprocessable(`Unsupported file type: ${input.mime}`);
  }
  if (input.bytes.length === 0) {
    throw ApiError.badRequest("Empty file");
  }
  if (input.bytes.length > MAX_UPLOAD_BYTES) {
    throw ApiError.unprocessable("File exceeds the 10 MB upload limit");
  }

  const id = randomUUID();
  const storageKey = `${id}.${UPLOAD_EXT_BY_MIME[input.mime]}`;
  await writeUploadBytes(storageKey, input.bytes);

  const row = await insertUpload({
    id,
    uploadedBy: input.userId,
    filename: input.filename.slice(0, 255) || "image",
    mime: input.mime,
    sizeBytes: input.bytes.length,
    storageKey,
  });
  return toDTO(row);
}

export type UploadDownload = {
  upload: UploadAttachment;
  bytes: Buffer;
};

// Fetches an upload's row + bytes for serving. Access control (uploader vs
// issue-viewer) is enforced by the route, which has the comment/issue
// context.
export async function getUploadForDownload(
  id: string,
): Promise<UploadDownload> {
  const upload = await findUploadById(id);
  if (!upload) throw ApiError.notFound("Upload not found");
  const bytes = await readUploadBytes(upload.storageKey);
  return { upload, bytes };
}

export async function getUploadById(
  id: string,
): Promise<UploadAttachment | null> {
  return findUploadById(id);
}

export async function linkCommentUploads(
  uploadIds: string[],
  commentId: string,
  userId: string,
): Promise<void> {
  await linkUploadsToComment(uploadIds, commentId, userId);
}

// Matches the upload ids embedded in rich-text content as
// `/api/v1/uploads/<uuid>` (the src of pasted/dropped description images).
const UPLOAD_URL_RE =
  /\/api\/v1\/uploads\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

export function extractUploadIdsFromContent(
  content: string | null | undefined,
): string[] {
  if (!content) return [];
  const ids = new Set<string>();
  for (const match of content.matchAll(UPLOAD_URL_RE)) {
    ids.add(match[1].toLowerCase());
  }
  return [...ids];
}

// Links every upload referenced in an issue description to that issue, so
// anyone who can view the issue can also fetch the image bytes. Best-effort:
// owner-scoped linking means a foreign or already-linked id is silently
// skipped. Called whenever a description is created or edited.
export async function linkIssueDescriptionUploads(
  issueId: string,
  description: string | null | undefined,
  userId: string,
): Promise<void> {
  const ids = extractUploadIdsFromContent(description);
  if (ids.length === 0) return;
  await linkUploadsToIssue(ids, issueId, userId);
}

export async function getCommentAttachments(
  commentId: string,
): Promise<UploadDTO[]> {
  const rows = await listUploadsByComment(commentId);
  return rows.map(toDTO);
}

// Minimal structural slice of HostClient so this module needn't import the
// host package (avoids a runtime import cycle with host/in-process, which
// imports the storage helpers here).
type UploadCapableHost = {
  saveUpload(input: {
    storageKey: string;
    filename: string;
    contentBase64: string;
  }): Promise<{ absPath: string }>;
};

// Pushes a comment's attachments onto `host` and returns their absolute
// paths there. Used when forwarding a comment into an agent session so the
// prompt can reference the image by a path the CLI (running on that host)
// can read. Returns [] when the comment has no attachments.
export async function materializeCommentAttachmentsOnHost(
  commentId: string,
  host: UploadCapableHost,
): Promise<string[]> {
  const rows = await listUploadsByComment(commentId);
  const paths: string[] = [];
  for (const row of rows) {
    const bytes = await readUploadBytes(row.storageKey);
    const { absPath } = await host.saveUpload({
      storageKey: row.storageKey,
      filename: row.filename,
      contentBase64: bytes.toString("base64"),
    });
    paths.push(absPath);
  }
  return paths;
}

// Appends image file paths to a prompt so the interactive `claude` CLI reads
// them. Bare paths on their own lines, after the text. No-op when empty.
export function appendAttachmentPaths(
  prompt: string,
  paths: string[],
): string {
  if (paths.length === 0) return prompt;
  const block = paths.map((p) => `Attached image: ${p}`).join("\n");
  return prompt ? `${prompt}\n\n${block}` : block;
}

// Batch variant for comment lists: returns a map of commentId → attachments
// so callers avoid an N+1 query.
export async function getAttachmentsByCommentIds(
  commentIds: string[],
): Promise<Map<string, UploadDTO[]>> {
  const rows = await listUploadsByCommentIds(commentIds);
  const map = new Map<string, UploadDTO[]>();
  for (const row of rows) {
    if (!row.commentId) continue;
    const list = map.get(row.commentId) ?? [];
    list.push(toDTO(row));
    map.set(row.commentId, list);
  }
  return map;
}
