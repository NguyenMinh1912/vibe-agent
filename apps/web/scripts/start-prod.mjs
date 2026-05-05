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

// Custom server entry — wraps Next.js plus the browser-facing WebSocket on
// the same port (see apps/web/server.ts). tsx is the runtime so the file
// stays TypeScript and resolves the same `@/` path aliases as the app.
const child = spawn(
  process.execPath,
  ["--import", "tsx", "server.ts", ...process.argv.slice(2)],
  { stdio: "inherit", env: process.env },
);

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
