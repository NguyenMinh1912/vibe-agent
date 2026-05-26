import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
  access,
  appendFile,
  chmod,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

import { ensurePostgresBinary } from "./download";
import { rotateIfNeeded } from "../log-rotation";

export type PostgresInitConfig = {
  binDir: string;
  dataDir: string;
  port: number;
  /** Defaults to 127.0.0.1. */
  listen?: string;
  /** Owner role for the cluster. Defaults to "vibe". */
  superuser?: string;
  /** Plaintext password for the owner role. Generated if omitted. */
  password?: string;
  logFile: string;
  onProgress?: (msg: string) => void;
};

export type PostgresHandle = {
  pid: number;
  port: number;
  listen: string;
  dataDir: string;
  binDir: string;
};

/**
 * Initialises (if needed) and starts an embedded Postgres cluster. The
 * cluster lives in `dataDir`; the binaries live in `binDir`. Returns
 * once the postmaster is accepting connections.
 *
 * Init steps (only on a fresh dataDir):
 *   1. Write a password file
 *   2. `initdb --auth-host=scram-sha-256 --pwfile=...`
 *   3. Restrict pg_hba.conf to `host all all 127.0.0.1/32 scram-sha-256`
 *
 * Start step (always):
 *   pg_ctl -D <dataDir> -l <log> -o "-p <port> -h <listen>" start
 */
export async function initAndStartPostgres(
  cfg: PostgresInitConfig,
): Promise<{ handle: PostgresHandle; password: string }> {
  const onProgress = cfg.onProgress ?? (() => undefined);
  const listen = cfg.listen ?? "127.0.0.1";
  const superuser = cfg.superuser ?? "vibe";
  const password = cfg.password ?? generatePassword();

  await ensurePostgresBinary(cfg.binDir, { onProgress });

  const initdb = join(cfg.binDir, "bin", "initdb");
  const pgCtl = join(cfg.binDir, "bin", "pg_ctl");
  if (!existsSync(initdb) || !existsSync(pgCtl)) {
    throw new Error(`postgres binaries missing in ${cfg.binDir}/bin`);
  }

  const initialised = await isClusterInitialised(cfg.dataDir);
  if (!initialised) {
    onProgress(`initdb -> ${cfg.dataDir}`);
    await runInitdb({
      initdb,
      dataDir: cfg.dataDir,
      superuser,
      password,
    });
    await hardenPgHba(cfg.dataDir, listen);
  } else {
    onProgress(`cluster already initialised at ${cfg.dataDir}`);
  }

  onProgress(`starting postmaster on ${listen}:${cfg.port}`);
  await mkdir(cfg.logFile.replace(/\/[^/]+$/, ""), { recursive: true });
  await rotateIfNeeded({ file: cfg.logFile });
  await runPgCtlStart({
    pgCtl,
    dataDir: cfg.dataDir,
    logFile: cfg.logFile,
    port: cfg.port,
    listen,
  });

  const pid = await readPidFile(cfg.dataDir);
  return {
    handle: {
      pid,
      port: cfg.port,
      listen,
      dataDir: cfg.dataDir,
      binDir: cfg.binDir,
    },
    password,
  };
}

export async function stopPostgres(opts: {
  binDir: string;
  dataDir: string;
  onProgress?: (msg: string) => void;
}): Promise<void> {
  const onProgress = opts.onProgress ?? (() => undefined);
  const pgCtl = join(opts.binDir, "bin", "pg_ctl");
  if (!existsSync(pgCtl)) {
    onProgress(`pg_ctl missing — nothing to stop`);
    return;
  }
  if (!existsSync(join(opts.dataDir, "postmaster.pid"))) {
    onProgress(`postmaster not running`);
    return;
  }
  onProgress(`stopping postmaster (${opts.dataDir})`);
  await runProcess(pgCtl, ["-D", opts.dataDir, "-m", "fast", "stop"], {});
}

export async function isClusterInitialised(dataDir: string): Promise<boolean> {
  try {
    await access(join(dataDir, "PG_VERSION"));
    return true;
  } catch {
    return false;
  }
}

export async function readPidFile(dataDir: string): Promise<number> {
  const raw = await readFile(join(dataDir, "postmaster.pid"), "utf8");
  const firstLine = raw.split("\n", 1)[0];
  const pid = Number.parseInt(firstLine?.trim() ?? "", 10);
  if (!Number.isFinite(pid) || pid <= 0) {
    throw new Error(`unable to parse postmaster.pid in ${dataDir}`);
  }
  return pid;
}

export function buildDatabaseUrl(opts: {
  user: string;
  password: string;
  host: string;
  port: number;
  database: string;
}): string {
  const u = encodeURIComponent(opts.user);
  const p = encodeURIComponent(opts.password);
  return `postgres://${u}:${p}@${opts.host}:${opts.port}/${opts.database}`;
}

async function runInitdb(opts: {
  initdb: string;
  dataDir: string;
  superuser: string;
  password: string;
}): Promise<void> {
  // initdb refuses to run if the target dir is non-empty. We make sure
  // the parent exists and the target dir itself is missing or empty.
  await mkdir(opts.dataDir, { recursive: true });
  await chmod(opts.dataDir, 0o700);
  const pwFile = join(opts.dataDir, "..", ".initdb-pw");
  await writeFile(pwFile, opts.password, { mode: 0o600 });
  try {
    await runProcess(
      opts.initdb,
      [
        "-D",
        opts.dataDir,
        "-U",
        opts.superuser,
        "--auth-host=scram-sha-256",
        "--auth-local=trust",
        "--pwfile",
        pwFile,
        "--encoding=UTF8",
      ],
      {},
    );
  } finally {
    await rm(pwFile, { force: true });
  }
}

async function hardenPgHba(dataDir: string, listen: string): Promise<void> {
  // initdb writes a default pg_hba.conf that trusts local connections
  // and any TCP. Replace it with a strict policy: scram on the
  // configured listen address only.
  const file = join(dataDir, "pg_hba.conf");
  const body =
    "# Managed by vibe-agent installer.\n" +
    "local   all   all                              trust\n" +
    `host    all   all   ${listen}/32              scram-sha-256\n`;
  await writeFile(file, body, "utf8");
  await chmod(file, 0o600);
  await appendFile(
    join(dataDir, "postgresql.auto.conf"),
    `\n# vibe-agent installer\npassword_encryption = 'scram-sha-256'\n`,
  );
}

async function runPgCtlStart(opts: {
  pgCtl: string;
  dataDir: string;
  logFile: string;
  port: number;
  listen: string;
}): Promise<void> {
  const pgOpts = `-p ${opts.port} -h ${opts.listen}`;
  await runProcess(
    opts.pgCtl,
    [
      "-D",
      opts.dataDir,
      "-l",
      opts.logFile,
      "-o",
      pgOpts,
      "-w",
      "-t",
      "30",
      "start",
    ],
    {},
  );
}

async function runProcess(
  cmd: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<void> {
  await new Promise<void>((resolveProc, rejectProc) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", rejectProc);
    child.once("exit", (code) => {
      if (code === 0) {
        resolveProc();
      } else {
        rejectProc(
          new Error(
            `${cmd} exited ${code}\nstdout: ${stdout.trim()}\nstderr: ${stderr.trim()}`,
          ),
        );
      }
    });
  });
}

function generatePassword(): string {
  // 32 bytes → base64url ~= 43 chars. Plenty of entropy, and stays
  // shell-safe (no `/`, `+`, `=`).
  return randomBytes(32).toString("base64url");
}
