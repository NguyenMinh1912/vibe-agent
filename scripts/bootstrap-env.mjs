#!/usr/bin/env node
import { copyFileSync, existsSync } from "node:fs";

const target = ".env";
const source = ".env.example";

if (existsSync(target)) process.exit(0);

if (!existsSync(source)) {
  console.error(`[env] ${source} is missing — cannot bootstrap ${target}.`);
  process.exit(1);
}

copyFileSync(source, target);
console.log(`[env] Created ${target} from ${source}. Edit it for your setup.`);
