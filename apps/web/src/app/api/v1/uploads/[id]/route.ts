import { NextResponse } from "next/server";

import { ApiError, handler, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { findCommentById } from "@/server/comments/comment.repository";
import { getUploadForDownload } from "@/server/uploads";

// GET /api/v1/uploads/[id] — stream an upload's bytes (thumbnails in the
// comment thread, images embedded in issue descriptions). The uploader can
// always read it; once the upload is linked to a comment or an issue
// description, anyone who can view that issue can too.
export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);

  const { upload, bytes } = await getUploadForDownload(id);

  if (upload.uploadedBy !== session.user.id) {
    // Resolve the issue the upload belongs to — directly (description image)
    // or through its comment — then check the viewer can see that issue.
    let issueId: string | null = upload.issueId;
    if (!issueId && upload.commentId) {
      const comment = await findCommentById(upload.commentId);
      if (!comment) throw ApiError.notFound("Upload not found");
      issueId = comment.issueId;
    }
    if (!issueId) {
      throw ApiError.forbidden("Not allowed to view this upload");
    }
    await assertCanAccessIssue(
      session.user.id,
      session.user.role,
      issueId,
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
