#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

import { config } from "dotenv";

const envFile = ".env.prod";

if (!existsSync(envFile)) {
  console.error(`[start:prod] ${envFile} not found`);
  process.exit(1);
}

const result = config({ path: envFile });
if (result.error) {
  console.error(`[start:prod] failed to load ${envFile}:`, result.error);
  process.exit(1);
}

const child = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", ...process.argv.slice(2)],
  { stdio: "inherit", env: process.env },
);

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
