import { existsSync } from "node:fs";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { join, resolve } from "node:path";

import { cliName } from "./cli-name";
import type { DataPaths } from "./paths";

export type AutostartPlan = {
  kind: "systemd" | "launchd";
  /** Where we write the rendered unit file inside the data dir. */
  artifactPath: string;
  /** Where the OS expects the unit to live to actually take effect. */
  systemPath: string;
  /** Manual installation commands the user should run if we can't install for them. */
  installCommands: string[];
  /** True when we wrote the file directly to systemPath (because we had perms). */
  installed: boolean;
};

/**
 * Render and (best-effort) install an OS service unit. We never assume
 * root: we always write the rendered unit into the data dir, and only
 * copy it into `/etc/systemd/system` (or `~/Library/LaunchAgents`) when
 * the writes don't require elevation. Otherwise we hand the operator
 * the exact sudo commands to run.
 */
export async function writeAutostartUnit(opts: {
  paths: DataPaths;
  nodePath: string;
  cliPath: string;
  dataDir: string;
}): Promise<AutostartPlan> {
  if (process.platform === "linux") return writeSystemdUnit(opts);
  if (process.platform === "darwin") return writeLaunchdPlist(opts);
  throw new Error(
    `autostart not supported on ${process.platform} — run \`${cliName()} start\` manually.`,
  );
}

async function writeSystemdUnit(opts: {
  paths: DataPaths;
  nodePath: string;
  cliPath: string;
  dataDir: string;
}): Promise<AutostartPlan> {
  const user = userInfo().username;
  const unit = renderSystemdUnit({
    user,
    nodePath: opts.nodePath,
    cliPath: opts.cliPath,
    dataDir: opts.dataDir,
    logFile: join(opts.paths.logsDir, "vibe-agent.systemd.log"),
  });

  const autostartDir = join(opts.dataDir, "systemd");
  await mkdir(autostartDir, { recursive: true });
  const artifactPath = join(autostartDir, "vibe-agent.service");
  await writeFile(artifactPath, unit, "utf8");
  await chmod(artifactPath, 0o644);

  const systemPath = "/etc/systemd/system/vibe-agent.service";
  const canInstall = await canWriteSystemwide(systemPath);
  if (canInstall) {
    await writeFile(systemPath, unit, "utf8");
    return {
      kind: "systemd",
      artifactPath,
      systemPath,
      installCommands: [
        "systemctl daemon-reload",
        "systemctl enable --now vibe-agent.service",
      ],
      installed: true,
    };
  }

  return {
    kind: "systemd",
    artifactPath,
    systemPath,
    installCommands: [
      `sudo cp ${artifactPath} ${systemPath}`,
      "sudo systemctl daemon-reload",
      "sudo systemctl enable --now vibe-agent.service",
    ],
    installed: false,
  };
}

async function writeLaunchdPlist(opts: {
  paths: DataPaths;
  nodePath: string;
  cliPath: string;
  dataDir: string;
}): Promise<AutostartPlan> {
  const plist = renderLaunchdPlist({
    nodePath: opts.nodePath,
    cliPath: opts.cliPath,
    dataDir: opts.dataDir,
    logFile: join(opts.paths.logsDir, "vibe-agent.launchd.log"),
  });

  const autostartDir = join(opts.dataDir, "launchd");
  await mkdir(autostartDir, { recursive: true });
  const artifactPath = join(autostartDir, "com.vibeagent.app.plist");
  await writeFile(artifactPath, plist, "utf8");
  await chmod(artifactPath, 0o644);

  const userAgents = join(homedir(), "Library", "LaunchAgents");
  const systemPath = join(userAgents, "com.vibeagent.app.plist");
  try {
    await mkdir(userAgents, { recursive: true });
    await writeFile(systemPath, plist, "utf8");
    return {
      kind: "launchd",
      artifactPath,
      systemPath,
      installCommands: [`launchctl load ${systemPath}`],
      installed: true,
    };
  } catch {
    return {
      kind: "launchd",
      artifactPath,
      systemPath,
      installCommands: [
        `mkdir -p ${userAgents}`,
        `cp ${artifactPath} ${systemPath}`,
        `launchctl load ${systemPath}`,
      ],
      installed: false,
    };
  }
}

export async function uninstallAutostart(opts: {
  paths: DataPaths;
}): Promise<{ removed: boolean; commands: string[] } | null> {
  if (process.platform === "linux") {
    const systemPath = "/etc/systemd/system/vibe-agent.service";
    if (existsSync(systemPath)) {
      const canWrite = await canWriteSystemwide(systemPath);
      if (canWrite) {
        try {
          await rm(systemPath, { force: true });
          return {
            removed: true,
            commands: [
              "systemctl daemon-reload",
              "systemctl disable vibe-agent.service",
            ],
          };
        } catch {
          // fall through to the sudo path
        }
      }
      return {
        removed: false,
        commands: [
          "sudo systemctl disable --now vibe-agent.service",
          `sudo rm ${systemPath}`,
          "sudo systemctl daemon-reload",
        ],
      };
    }
    return null;
  }
  if (process.platform === "darwin") {
    const systemPath = join(
      homedir(),
      "Library",
      "LaunchAgents",
      "com.vibeagent.app.plist",
    );
    if (existsSync(systemPath)) {
      try {
        await rm(systemPath, { force: true });
        return {
          removed: true,
          commands: [`launchctl unload ${systemPath} 2>/dev/null || true`],
        };
      } catch {
        return {
          removed: false,
          commands: [
            `launchctl unload ${systemPath}`,
            `rm ${systemPath}`,
          ],
        };
      }
    }
    return null;
  }
  return null;
}

function renderSystemdUnit(opts: {
  user: string;
  nodePath: string;
  cliPath: string;
  dataDir: string;
  logFile: string;
}): string {
  return [
    "# Managed by vibe-agent installer.",
    "[Unit]",
    "Description=vibe-agent (web + embedded postgres)",
    "After=network.target",
    "",
    "[Service]",
    "Type=simple",
    `User=${opts.user}`,
    `WorkingDirectory=${opts.dataDir}`,
    `ExecStart=${opts.nodePath} ${opts.cliPath} start --data-dir ${opts.dataDir}`,
    `ExecStop=${opts.nodePath} ${opts.cliPath} stop --data-dir ${opts.dataDir}`,
    "Restart=on-failure",
    "RestartSec=5",
    `StandardOutput=append:${opts.logFile}`,
    `StandardError=append:${opts.logFile}`,
    "",
    "[Install]",
    "WantedBy=multi-user.target",
    "",
  ].join("\n");
}

function renderLaunchdPlist(opts: {
  nodePath: string;
  cliPath: string;
  dataDir: string;
  logFile: string;
}): string {
  const args = [opts.nodePath, opts.cliPath, "start", "--data-dir", opts.dataDir];
  const argsXml = args.map((a) => `      <string>${escapeXml(a)}</string>`).join("\n");
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
    `<plist version="1.0"><dict>`,
    `  <key>Label</key><string>com.vibeagent.app</string>`,
    `  <key>ProgramArguments</key>`,
    `    <array>`,
    argsXml,
    `    </array>`,
    `  <key>WorkingDirectory</key><string>${escapeXml(opts.dataDir)}</string>`,
    `  <key>StandardOutPath</key><string>${escapeXml(opts.logFile)}</string>`,
    `  <key>StandardErrorPath</key><string>${escapeXml(opts.logFile)}</string>`,
    `  <key>RunAtLoad</key><true/>`,
    `  <key>KeepAlive</key>`,
    `    <dict><key>SuccessfulExit</key><false/></dict>`,
    `</dict></plist>`,
    "",
  ].join("\n");
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function canWriteSystemwide(path: string): Promise<boolean> {
  // Effective-uid 0 is the only reliable indicator on Linux. Trying a
  // probe write and rolling back is racy and noisy in logs.
  if (process.getuid && process.getuid() === 0) {
    const dir = resolve(path, "..");
    return existsSync(dir);
  }
  return false;
}
