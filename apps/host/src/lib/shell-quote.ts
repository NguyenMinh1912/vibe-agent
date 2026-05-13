/**
 * POSIX single-quote escape: wrap a value in single quotes and replace
 * any embedded single quote with the standard `'\''` sequence. Safe for
 * arbitrary paths, env values, and remote scripts.
 *
 * Previously duplicated in `agent/shell-quote.ts`, `ci-cd/ssh-credentials.ts`,
 * and `ci-cd/tmux-step.ts`. Centralised here so a future change (e.g.
 * adopting a stricter validator instead of escaping) lands in one place.
 */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
