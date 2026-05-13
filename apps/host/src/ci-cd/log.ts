/**
 * Backwards-compat shim. The host-wide logger now lives at `lib/log.ts`
 * and serves every subsystem (agent runtime, outbox relay, bootstrap, …)
 * with the same format and gating rules. Existing CI/CD call sites keep
 * working through this re-export; new code SHOULD import `createLogger`
 * from `lib/log` directly.
 */
export { createLogger as createCicdLogger, type Logger as CicdLogger } from "../lib/log";
