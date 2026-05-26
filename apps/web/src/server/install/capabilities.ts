import "server-only";

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

import type {
  InstallCapabilitiesDTO,
  InstallMethodCapability,
} from "@/lib/validations/install-job-schema";

const PROBE_TIMEOUT_MS = 2_000;

/**
 * Run `cmd args` and resolve to its stdout, or `null` if the process
 * fails / exits non-zero / times out. Used only for capability probes —
 * we never let a stuck binary block the request.
 */
async function probe(cmd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // already dead — ignore
        }
        resolve(null);
      }
    }, PROBE_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.on("error", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(null);
    });
    child.on("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(code === 0 ? stdout.trim() : null);
    });
  });
}

/**
 * Detect when this process is itself running inside a container. The
 * UI uses this to refuse "Process" / "Service" install (which would
 * install the agent inside the same container, not the real host).
 */
function detectContainer(): boolean {
  if (existsSync("/.dockerenv")) return true;
  if (existsSync("/run/.containerenv")) return true;
  if (process.env.KUBERNETES_SERVICE_HOST) return true;
  return false;
}

async function probeDocker(): Promise<InstallMethodCapability> {
  // `docker version --format` is cheap and exercises both the CLI and
  // the daemon socket. We also surface the engine version so the UI
  // can render it as detail under the option.
  const versionOut = await probe("docker", [
    "version",
    "--format",
    "{{.Server.Version}}",
  ]);
  if (versionOut) {
    return {
      method: "docker",
      available: true,
      reason: "ok",
      detail: `Docker ${versionOut}`,
    };
  }
  // Distinguish "docker missing" from "daemon down" by checking if the
  // binary is on PATH at all.
  const which = await probe(process.platform === "win32" ? "where" : "which", [
    "docker",
  ]);
  return {
    method: "docker",
    available: false,
    reason: which ? "docker_daemon_unreachable" : "docker_not_installed",
  };
}

async function probeServiceManager(
  platform: NodeJS.Platform,
  inContainer: boolean,
): Promise<InstallMethodCapability> {
  if (inContainer) {
    return {
      method: "service",
      available: false,
      reason: "running_inside_container",
    };
  }
  if (platform === "linux") {
    const out = await probe("systemctl", ["--version"]);
    if (out) {
      const firstLine = out.split("\n", 1)[0] ?? "systemd";
      return {
        method: "service",
        available: true,
        reason: "ok",
        detail: firstLine,
      };
    }
    return { method: "service", available: false, reason: "systemd_not_present" };
  }
  if (platform === "darwin") {
    const out = await probe("launchctl", ["version"]);
    if (out !== null) {
      return {
        method: "service",
        available: true,
        reason: "ok",
        detail: "launchd",
      };
    }
    return { method: "service", available: false, reason: "launchd_not_present" };
  }
  return {
    method: "service",
    available: false,
    reason: "unsupported_platform",
  };
}

export async function probeInstallCapabilities(): Promise<InstallCapabilitiesDTO> {
  const platform = process.platform;
  const inContainer = detectContainer();

  // `process` is "always" available — we just refuse to offer it when
  // the web app is itself sandboxed inside a container, since spawning
  // a child can only install inside that same container.
  const processCap: InstallMethodCapability = inContainer
    ? {
        method: "process",
        available: false,
        reason: "running_inside_container",
      }
    : { method: "process", available: true, reason: "ok" };

  const [serviceCap, dockerCap] = await Promise.all([
    probeServiceManager(platform, inContainer),
    probeDocker(),
  ]);

  return {
    platform,
    inContainer,
    methods: [processCap, serviceCap, dockerCap],
  };
}
