import { NextResponse } from "next/server";

import { ApiError, handler, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { findCommentById } from "@/server/comments/comment.repository";
import { getUploadForDownload } from "@/server/uploads";

// GET /api/v1/uploads/[id] — stream an upload's bytes (thumbnails in the
// comment thread). The uploader can always read it; once the upload is
// linked to a comment, anyone who can view that comment's issue can too.
export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);

  const { upload, bytes } = await getUploadForDownload(id);

  if (upload.uploadedBy !== session.user.id) {
    if (!upload.commentId) {
      throw ApiError.forbidden("Not allowed to view this upload");
    }
    const comment = await findCommentById(upload.commentId);
    if (!comment) throw ApiError.notFound("Upload not found");
    await assertCanAccessIssue(
      session.user.id,
      session.user.role,
      comment.issueId,
      "view",
    );
  }

  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": upload.mime,
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});
