#!/usr/bin/env node
// Runs drizzle-kit generate then ensures the new journal entry's `when`
// timestamp is strictly greater than all previous entries, preventing
// migration skips caused by clock skew (e.g. WSL drift, future-dated entries).

import { execSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";

const JOURNAL = resolve("drizzle/meta/_journal.json");

function readJournal() {
  return JSON.parse(readFileSync(JOURNAL, "utf8"));
}

const before = readJournal();
const maxBefore = Math.max(...before.entries.map((e) => e.when));

execSync("drizzle-kit generate", { stdio: "inherit" });

const after = readJournal();
const newEntries = after.entries.filter(
  (e) => !before.entries.some((b) => b.idx === e.idx)
);

if (newEntries.length === 0) {
  console.log("No new migrations generated.");
  process.exit(0);
}

let changed = false;
for (const entry of newEntries) {
  if (entry.when <= maxBefore) {
    entry.when = maxBefore + 1;
    changed = true;
    console.log(
      `Fixed timestamp for ${entry.tag}: set to ${entry.when} (was behind previous migrations)`
    );
  }
}

if (changed) {
  writeFileSync(JOURNAL, JSON.stringify(after, null, 2) + "\n");
}
