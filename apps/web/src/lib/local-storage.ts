/**
 * Safe `localStorage` access guarded for SSR (no `window`) and runtime
 * failures (private mode, quota). Returns `null` / no-ops instead of throwing
 * so callers don't need their own try/catch.
 */

export function readLocalStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocalStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures (private mode, quota, etc.).
  }
}
