import { defineConfig } from "tsup";

// `vibe-agent` is published as a single CLI entry. The protocol package
// is bundled in (noExternal) so we don't have to publish it separately;
// runtime deps stay external so npm install resolves them on the user's
// machine. SQLite is Node's built-in `node:sqlite` (no native addon).
export default defineConfig({
  entry: { cli: "src/cli.ts" },
  format: ["esm"],
  target: "node22",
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
