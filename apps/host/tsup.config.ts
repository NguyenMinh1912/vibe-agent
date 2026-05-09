import { defineConfig } from "tsup";

// `vibe-agent` is published as a single CLI entry. The protocol package
// is bundled in (noExternal) so we don't have to publish it separately;
// runtime deps with native bindings (better-sqlite3) stay external so
// npm install resolves them on the user's machine.
export default defineConfig({
  entry: { cli: "src/cli.ts" },
  format: ["esm"],
  target: "node20",
  platform: "node",
  outDir: "dist",
  clean: true,
  splitting: false,
  sourcemap: false,
  shims: false,
  dts: false,
  noExternal: ["@vibe/host-protocol"],
  banner: { js: "#!/usr/bin/env node" },
});
