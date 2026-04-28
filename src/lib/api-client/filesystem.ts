import type { BrowseFolderDTO } from "@/lib/validations/filesystem-schema";

import { apiFetch } from "./fetch";

export function browseFolderRequest(path?: string): Promise<BrowseFolderDTO> {
  const params = new URLSearchParams();
  if (path && path.length > 0) params.set("path", path);
  const qs = params.toString();
  const url = qs
    ? `/api/v1/filesystem/browse?${qs}`
    : `/api/v1/filesystem/browse`;
  return apiFetch<BrowseFolderDTO>(url, { method: "GET" });
}
