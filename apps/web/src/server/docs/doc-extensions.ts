import "server-only";

/**
 * File extensions treated as "documentation" by the Local docs browser.
 * The tree shows every folder (so users can navigate) but only files whose
 * name ends with one of these extensions.
 */
export const DOC_FILE_EXTENSIONS = [
  ".md",
  ".markdown",
  ".mdx",
  ".txt",
  ".rst",
  ".adoc",
] as const;

/** True when `name` ends with a known documentation extension (case-insensitive). */
export function isDocFile(name: string): boolean {
  const lower = name.toLowerCase();
  return DOC_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}
