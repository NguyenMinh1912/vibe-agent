#!/usr/bin/env node
// Wipe Next.js's persisted dev cache before each `pnpm dev` / `pnpm start`.
//
// Why: the custom server boots Next in dev mode (NODE_ENV !== "production")
// and loads `.next/dev/server/app-paths-manifest.json` from disk. That
// manifest persists across restarts and goes stale when route files are
// added between runs — Turbopack compiles the new route.js to disk but the
// manifest the request router reads doesn't list it, so the route 404s
// until the file is touched. Removing the cache forces a fresh discovery
// pass on boot and eliminates the failure mode. See VIBE-206.

import { rm } from "node:fs/promises";
import { existsSync } from "node:fs";

const target = ".next/dev";

if (!existsSync(target)) process.exit(0);

await rm(target, { recursive: true, force: true });
console.log(`[clean-dev-cache] removed ${target}`);
