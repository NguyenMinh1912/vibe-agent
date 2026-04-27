const STORAGE_KEY = "vibe-agent:last-project-id";

export function rememberLastProjectId(projectId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, projectId);
  } catch {
    // Ignore storage failures (private mode, quota, etc.).
  }
}

export function readLastProjectId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}
