/**
 * @deprecated Re-export shim. New code should import from
 * `apps/host/src/lib/shell-quote` directly. Kept so any in-flight branch
 * that still imports `./agent/shell-quote` keeps working.
 */
export { shellQuote } from "../lib/shell-quote";
