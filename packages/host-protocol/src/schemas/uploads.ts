import { z } from "zod";

/**
 * Upload byte-transfer RPC (VIBE-368). The web app holds the canonical copy
 * of a user-uploaded comment image on its own disk; to forward it into a
 * session's interactive `claude` CLI the bytes must also exist on the host
 * that owns that PTY. The web ships the base64 bytes over the agent-link WS;
 * the host writes them under its uploads dir and returns the absolute path,
 * which the web then types into the prompt so the CLI can read the image.
 */
export const SaveUploadRequestSchema = z.object({
  /** Flat storage filename (`<uuid>.<ext>`); must not contain path separators. */
  storageKey: z.string().min(1).max(256),
  /** Original filename, kept only for logging/diagnostics. */
  filename: z.string().min(1).max(255),
  /** File bytes, base64-encoded. */
  contentBase64: z.string().min(1),
});
export type SaveUploadRequest = z.infer<typeof SaveUploadRequestSchema>;

export const SaveUploadResponseSchema = z.object({
  /** Absolute path to the written file on the host filesystem. */
  absPath: z.string().min(1),
});
export type SaveUploadResponse = z.infer<typeof SaveUploadResponseSchema>;
