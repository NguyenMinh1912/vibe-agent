import { z } from "zod";

export const InstallMethodSchema = z.enum(["process", "service", "docker"]);
export type InstallMethod = z.infer<typeof InstallMethodSchema>;

export const InstallJobStatusSchema = z.enum([
  "pending",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export type InstallJobStatus = z.infer<typeof InstallJobStatusSchema>;

export const InstallLogStreamSchema = z.enum(["stdout", "stderr", "system"]);
export type InstallLogStream = z.infer<typeof InstallLogStreamSchema>;

/**
 * Method-specific options the wizard collects. Optional — sensible
 * defaults are filled in by the strategy when omitted.
 */
export const InstallOptionsSchema = z
  .object({
    /** Working directory for the host's local data (sqlite, logs). */
    dataDir: z.string().min(1).optional(),
    /** For `service`: also enable on boot (systemctl --now). */
    autostart: z.boolean().optional(),
    /** For `docker`: image tag to run (defaults to `vibe-agent:host`). */
    dockerImage: z.string().min(1).optional(),
    /** For `docker`: host directory to bind into /workspace. */
    reposPath: z.string().min(1).optional(),
  })
  .partial();
export type InstallOptions = z.infer<typeof InstallOptionsSchema>;

export const StartLocalInstallSchema = z.object({
  hostId: z.string().uuid(),
  method: InstallMethodSchema,
  options: InstallOptionsSchema.optional(),
  /**
   * The plaintext host API key freshly minted from `POST /api/v1/hosts`
   * (or `POST /api/v1/hosts/[id]/rotate-token`). Forwarded to the host
   * process via the spawn env; never persisted on this side.
   */
  hostKey: z.string().min(1),
});
export type StartLocalInstallInput = z.infer<typeof StartLocalInstallSchema>;

export type InstallCapabilityReason =
  | "ok"
  | "docker_not_installed"
  | "docker_daemon_unreachable"
  | "systemd_not_present"
  | "launchd_not_present"
  | "running_inside_container"
  | "unsupported_platform";

export type InstallMethodCapability = {
  method: InstallMethod;
  available: boolean;
  /** Stable code for the reason — UI maps these to localised copy. */
  reason: InstallCapabilityReason;
  /** Free-form human-readable detail (e.g. detected docker version). */
  detail?: string;
};

export type InstallCapabilitiesDTO = {
  platform: NodeJS.Platform;
  inContainer: boolean;
  methods: InstallMethodCapability[];
};

export type InstallJobDTO = {
  id: string;
  hostId: string;
  method: InstallMethod;
  status: InstallJobStatus;
  options: InstallOptions | null;
  childPid: string | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
