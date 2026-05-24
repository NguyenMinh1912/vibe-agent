/**
 * Resolve a step's `workingDir` against the run's worktree root.
 * Strips any leading `/` so an absolute-looking path in the spec is
 * still interpreted as worktree-relative.
 */
export function stepWorkingDir(
  worktreePath: string,
  workingDir: string | undefined,
): string {
  return workingDir
    ? `${worktreePath}/${workingDir.replace(/^\/+/, "")}`
    : worktreePath;
}
