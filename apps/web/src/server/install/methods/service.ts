import "server-only";

import type { InstallOptions } from "@/lib/validations/install-job-schema";

import type { InstallStrategyContext, InstallStrategyHandle } from "./types";

/**
 * Service method (systemd unit / launchd plist).
 *
 * Not yet wired up — surfaces a clear failure so the API shape is in
 * place and the wizard can still drive a job through the manager.
 * Tracked as a follow-up to VIBE-241.
 */
export function startServiceInstall(
  ctx: InstallStrategyContext,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- consumed once service install is implemented
  _options: InstallOptions,
): InstallStrategyHandle {
  ctx.fail(
    "Service install (systemd / launchd) is not implemented yet. Use the Process method or install manually for now.",
  );
  return { kill: () => {}, awaitExit: Promise.resolve() };
}
