// Intercepts `import "server-only"` so the custom server can run under
// the default Node export condition. The npm package's default entry
// throws unconditionally — Next.js sidesteps that via its own bundler,
// but our tsx-driven server.ts has to import service modules that mark
// themselves with `server-only`, and we don't want each service to
// duplicate the marker every time we add a new one.
//
// Using the public `--import` hook keeps this isolated to the custom
// server runtime; Next.js dev/build is unaffected.

import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const stub = pathToFileURL(join(here, "server-only-stub.mjs")).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { url: stub, shortCircuit: true, format: "module" };
  }
  return nextResolve(specifier, context);
}
