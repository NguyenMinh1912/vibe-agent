// Image uploads for comments (VIBE-368). Kept image-only and deliberately
// small for now — "keep it simple": local-disk storage, no object store.

export const ALLOWED_UPLOAD_MIMES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

export type UploadMime = (typeof ALLOWED_UPLOAD_MIMES)[number];

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

// File extension used for the on-disk storage key, by mime type.
export const UPLOAD_EXT_BY_MIME: Record<UploadMime, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

export function isAllowedUploadMime(mime: string): mime is UploadMime {
  return (ALLOWED_UPLOAD_MIMES as readonly string[]).includes(mime);
}

export type UploadDTO = {
  id: string;
  url: string;
  filename: string;
  mime: string;
  size: number;
};
