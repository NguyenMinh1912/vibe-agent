// Registers the loader that maps `server-only` → empty module.
// Used via `node --import ./scripts/server-only-register.mjs`.
import { register } from "node:module";

register("./server-only-loader.mjs", import.meta.url);
