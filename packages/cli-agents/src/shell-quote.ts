/**
 * POSIX single-quote escaper, safe for interpolating an arbitrary value
 * into a `/bin/sh -c` command string. Wraps in single quotes and escapes
 * any embedded single quote as `'\''`.
 *
 * Shared by the CLI adapters here; the web (`agent/shell-quote.ts`) and
 * host (`lib/shell-quote.ts`) keep their own copies for non-adapter call
 * sites.
 */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
