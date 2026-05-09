// POSIX single-quote escape: wrap in single quotes and replace any
// embedded single quote with the standard '\'' sequence. Safe for
// arbitrary paths.
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
