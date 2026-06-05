import type { UploadDTO } from "@/lib/validations/upload-schema";

import { apiFetch } from "./fetch";

export function uploadImageRequest(file: File): Promise<UploadDTO> {
  const form = new FormData();
  form.append("file", file);
  return apiFetch<UploadDTO>("/api/v1/uploads", {
    method: "POST",
    body: form,
  });
}
