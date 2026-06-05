import { existsSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import pc from "picocolors";

import { buildPaths, resolveDataDir } from "../paths";
import { readConfig } from "../config-store";
import { cliName } from "../cli-name";

type ServiceName = "web" | "postgres";

export type LogsArgs = {
  dataDir?: string;
  service?: ServiceName | "all";
  follow?: boolean;
  /** Lines to print before following (or just print). Default 200. */
  tail?: number;
};

/**
 * `vibe-agent logs` — read or follow the web / postgres log files. We
 * deliberately implement tail in JS instead of shelling out so the
 * command works the same on every platform, and so an empty/missing
 * file produces a clear "no log yet" message instead of a `tail`
 * exit-code error.
 */
export async function runLogs(args: LogsArgs): Promise<void> {
  const paths = buildPaths(resolveDataDir(args.dataDir));
  const config = await readConfig(paths.configFile);
  if (!config) {
    process.stderr.write(
      `${pc.red("✗")} no install at ${paths.root}. Run ${pc.bold(`${cliName()} install`)} first.\n`,
    );
    process.exit(1);
  }

  const tailLines = args.tail ?? 200;
  const want = args.service ?? "all";
  const targets: { service: ServiceName; label: string; file: string }[] = [];
  if (want === "all" || want === "web") {
    targets.push({ service: "web", label: "web", file: paths.web.log });
  }
  if (want === "all" || want === "postgres") {
    if (config.postgres.mode === "embedded") {
      targets.push({
        service: "postgres",
        label: "postgres",
        file: paths.pg.log,
      });
    } else if (want === "postgres") {
      process.stderr.write(
        `${pc.yellow("!")} postgres logs are not available — this install uses an external database.\n`,
      );
      process.exit(0);
    }
  }

  if (targets.length === 0) {
    process.stderr.write(`${pc.red("✗")} no logs available for selection.\n`);
    process.exit(1);
  }

  // Print the existing tail for every target before we start following
  // any of them — gives readers context they'd otherwise miss.
  for (const t of targets) {
    process.stdout.write(pc.dim(`==> ${t.label} (${t.file}) <==\n`));
    if (!existsSync(t.file)) {
      process.stdout.write(pc.dim("  (no log yet)\n"));
      continue;
    }
    await printTail(t.file, tailLines);
  }

  if (!args.follow) return;

  process.stdout.write(pc.dim(`\n-- following ${targets.map((t) => t.label).join(", ")} (^C to exit) --\n`));
  await Promise.all(
    targets.map((t) => followFile(t.file, `[${t.label}] `)),
  );
}

async function printTail(file: string, lines: number): Promise<void> {
  // Read the last `lines` lines without slurping the whole file. We
  // step backwards in 16 KB chunks until we have enough newlines.
  const fh = await open(file, "r");
  try {
    const size = (await fh.stat()).size;
    if (size === 0) {
      process.stdout.write(pc.dim("  (empty)\n"));
      return;
    }
    const CHUNK = 16 * 1024;
    const buffers: Buffer[] = [];
    let position = size;
    let newlines = 0;
    while (position > 0 && newlines <= lines) {
      const readSize = Math.min(CHUNK, position);
      position -= readSize;
      const buf = Buffer.alloc(readSize);
      await fh.read(buf, 0, readSize, position);
      buffers.unshift(buf);
      newlines += countNewlines(buf);
    }
    const all = Buffer.concat(buffers).toString("utf8");
    const split = all.split("\n");
    const slice = split.slice(Math.max(0, split.length - lines - 1));
    process.stdout.write(slice.join("\n"));
    if (!all.endsWith("\n")) process.stdout.write("\n");
  } finally {
    await fh.close();
  }
}

function countNewlines(buf: Buffer): number {
  let count = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 0x0a) count++;
  return count;
}

async function followFile(file: string, prefix: string): Promise<void> {
  let position = existsSync(file) ? (await stat(file)).size : 0;
  while (true) {
    await delay(500);
    if (!existsSync(file)) continue;
    const s = await stat(file);
    if (s.size === position) continue;
    if (s.size < position) position = 0; // truncated/rotated
    const fh = await open(file, "r");
    try {
      const length = s.size - position;
      const buf = Buffer.alloc(length);
      await fh.read(buf, 0, length, position);
      position = s.size;
      const text = buf.toString("utf8");
      for (const line of text.split("\n")) {
        if (line.length === 0) continue;
        process.stdout.write(`${pc.dim(prefix)}${line}\n`);
      }
    } finally {
      await fh.close();
    }
  }
}
