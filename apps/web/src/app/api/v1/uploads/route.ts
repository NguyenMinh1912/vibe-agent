import { ApiError, created, handler, requireSession } from "@/lib/api";
import { createUpload } from "@/server/uploads";

// POST /api/v1/uploads — multipart form upload of a single image file
// (field name `file`). Returns the upload DTO; the row starts unlinked and
// is attached to a comment when that comment is posted.
export const POST = handler(async (req) => {
  const session = await requireSession(req);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw ApiError.badRequest("Expected multipart/form-data");
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    throw ApiError.badRequest("Missing `file` field");
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const dto = await createUpload({
    userId: session.user.id,
    filename: file.name,
    mime: file.type,
    bytes,
  });
  return created(dto);
});
