import { readLocalStorage, writeLocalStorage } from "@/lib/local-storage";

const STORAGE_KEY = "vibe-agent:last-project-id";

export function rememberLastProjectId(projectId: string): void {
  writeLocalStorage(STORAGE_KEY, projectId);
}

export function readLastProjectId(): string | null {
  return readLocalStorage(STORAGE_KEY);
}
