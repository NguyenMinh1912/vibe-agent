/**
 * Phase 1 spike: exercise the ProcessHost end-to-end against real
 * processes. Acts in place of a unit-test suite (the apps/host package
 * has no test framework configured) and as the smoke test Plan §Phase
 * 0 called for.
 *
 * Run with:
 *   pnpm --filter vibe-agent process-spike
 *
 * Exits 0 if every check passed, 1 otherwise.
 */

import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { processHost } from "./index";

type Check = { name: string; ok: boolean; detail?: string };
const checks: Check[] = [];
function record(name: string, ok: boolean, detail?: string): void {
  checks.push({ name, ok, detail });
  // eslint-disable-next-line no-console
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
}

async function readLog(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return "";
  }
}

function logPath(label: string): string {
  return join(
    tmpdir(),
    `vibe-process-spike-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.log`,
  );
}

async function pidAlive(pid: number): Promise<boolean> {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// ---- 1. PTY echo round-trip ----------------------------------------

async function checkPtyEcho(): Promise<void> {
  const path = logPath("pty-echo");
  const handle = await processHost.start({
    name: "spike-pty-echo",
    cwd: process.cwd(),
    command: "cat",
    logPath: path,
    mode: "pty",
  });
  handle.write("hello-pty\r");
  await sleep(150);
  await handle.kill();
  await rm(path, { force: true }).catch(() => undefined);
  // Re-read before deletion in a second start so we test the log
  // capture independently below.
}

// ---- 2. PTY captures output written before the first read -----------

async function checkPtyFastOutput(): Promise<void> {
  const path = logPath("pty-fast");
  const handle = await processHost.start({
    name: "spike-pty-fast",
    cwd: process.cwd(),
    command: "echo fast-pty; exit 0",
    logPath: path,
    mode: "pty",
  });
  await handle.exited;
  // Give setImmediate a tick to flush the sink.
  await sleep(50);
  const contents = await readLog(path);
  record(
    "pty: fast-failing output is captured (no pipe-pane race)",
    contents.includes("fast-pty"),
    contents.trim() || "(empty log)",
  );
  await rm(path, { force: true }).catch(() => undefined);
}

// ---- 3. Batch exit code + log capture ------------------------------

async function checkBatchExit(): Promise<void> {
  const path = logPath("batch-exit");
  const handle = await processHost.start({
    name: "spike-batch-exit",
    cwd: process.cwd(),
    command: "printf 'hello-batch\\n'; exit 42",
    logPath: path,
    mode: "batch",
  });
  const info = await handle.exited;
  await sleep(50);
  const contents = await readLog(path);
  record(
    "batch: exit code surfaced",
    info.code === 42,
    `code=${info.code}, signal=${info.signal}`,
  );
  record(
    "batch: stdout written to log",
    contents.includes("hello-batch"),
    contents.trim() || "(empty log)",
  );
  await rm(path, { force: true }).catch(() => undefined);
}

// ---- 4. Process-group SIGKILL kills grandchildren ------------------

async function checkProcessGroupKill(): Promise<void> {
  const path = logPath("kill-tree");
  const handle = await processHost.start({
    name: "spike-kill-tree",
    cwd: process.cwd(),
    // Fork a long-running grandchild and print its pid so we can
    // verify the kill reaches it. `wait` keeps the outer sh alive so
    // batch's exit-event timing doesn't tear everything down before
    // the test reads the pid.
    command: "sleep 600 & echo gc-pid=$!; wait",
    logPath: path,
    mode: "batch",
  });
  // Wait for the grandchild pid to appear in the log.
  let gcPid: number | null = null;
  for (let i = 0; i < 40; i++) {
    const m = (await readLog(path)).match(/gc-pid=(\d+)/);
    if (m) {
      gcPid = Number.parseInt(m[1], 10);
      break;
    }
    await sleep(50);
  }
  if (gcPid == null) {
    record("batch: grandchild pid captured", false, "no gc-pid in log");
    await handle.kill().catch(() => undefined);
    await rm(path, { force: true }).catch(() => undefined);
    return;
  }
  record("batch: grandchild pid captured", true, `pid=${gcPid}`);
  const aliveBefore = await pidAlive(gcPid);
  record("batch: grandchild alive before kill", aliveBefore);

  await handle.kill("SIGKILL");
  // Give the kernel a moment to reap.
  await sleep(150);
  const aliveAfter = await pidAlive(gcPid);
  record(
    "batch: process-group kill terminates grandchildren",
    !aliveAfter,
    `gc pid ${gcPid} ${aliveAfter ? "still alive" : "gone"}`,
  );
  await rm(path, { force: true }).catch(() => undefined);
}

// ---- 5. Registry collision detection -------------------------------

async function checkRegistryCollision(): Promise<void> {
  const path = logPath("collision");
  const a = await processHost.start({
    name: "spike-collision",
    cwd: process.cwd(),
    command: "sleep 60",
    logPath: path,
    mode: "batch",
  });
  let threw = false;
  try {
    await processHost.start({
      name: "spike-collision",
      cwd: process.cwd(),
      command: "sleep 60",
      logPath: path,
      mode: "batch",
    });
  } catch (err) {
    threw = err instanceof Error;
  }
  record("registry: duplicate name rejected", threw);
  record("registry: has() reports live process", processHost.has("spike-collision"));
  await a.kill();
  await sleep(100);
  record(
    "registry: handle removed after exit",
    !processHost.has("spike-collision"),
  );
  await rm(path, { force: true }).catch(() => undefined);
}

// ---- 6. CI/CD process-step wrapper round-trip ----------------------

async function checkCicdProcessStep(): Promise<void> {
  // Import lazily so the spike doesn't pull the CI/CD module if this
  // check is removed.
  const { spawnStep, waitForExit, killStep } = await import(
    "../ci-cd/process-step"
  );
  const runId = `spike-run-${Date.now().toString(36)}`;
  const stepRunId = `spike-step-${Date.now().toString(36)}`;
  const cwd = process.cwd();

  // Script step: print to stdout, exit with a specific non-zero code.
  const spawned = await spawnStep({
    runId,
    stepRunId,
    worktreePath: cwd,
    step: {
      kind: "script",
      stepRunId,
      index: 0,
      id: "spike-script",
      dependsOn: [],
      name: "spike-script",
      script: "printf 'cicd-step\\n'; exit 7",
      continueOnError: false,
    },
  });
  const exit = await waitForExit(
    {
      stepRunId,
      processName: spawned.processName,
      logPath: spawned.logPath,
    },
  );
  const log = await readLog(spawned.logPath);
  record(
    "cicd: script exit code surfaced via waitForExit",
    exit.exitCode === 7,
    `code=${exit.exitCode}`,
  );
  record(
    "cicd: script stdout captured in log",
    log.includes("cicd-step"),
    log.trim() || "(empty log)",
  );
  record(
    "cicd: logOffset matches file size",
    exit.logOffset === log.length,
    `offset=${exit.logOffset}, size=${log.length}`,
  );
  await rm(spawned.logPath, { force: true }).catch(() => undefined);

  // Cancel-via-abort: long-running step + abort signal → exit 137.
  const cancelStepRunId = `spike-cancel-${Date.now().toString(36)}`;
  const cancelled = await spawnStep({
    runId,
    stepRunId: cancelStepRunId,
    worktreePath: cwd,
    step: {
      kind: "script",
      stepRunId: cancelStepRunId,
      index: 1,
      id: "spike-cancel",
      dependsOn: [],
      name: "spike-cancel",
      script: "sleep 30",
      continueOnError: false,
    },
  });
  const abort = new AbortController();
  setTimeout(() => abort.abort(), 50);
  const cancelExit = await waitForExit(
    {
      stepRunId: cancelStepRunId,
      processName: cancelled.processName,
      logPath: cancelled.logPath,
    },
    abort.signal,
  );
  record(
    "cicd: abort signal kills step and reports 137",
    cancelExit.exitCode === 137,
    `code=${cancelExit.exitCode}`,
  );
  await rm(cancelled.logPath, { force: true }).catch(() => undefined);

  // killStep on an unknown name is a no-op.
  let killThrew = false;
  try {
    await killStep("spike-unknown-name");
  } catch {
    killThrew = true;
  }
  record("cicd: killStep on unknown name is a no-op", !killThrew);
}

// ---- main ----------------------------------------------------------

async function main(): Promise<void> {
  await checkPtyEcho();
  await checkPtyFastOutput();
  await checkBatchExit();
  await checkProcessGroupKill();
  await checkRegistryCollision();
  await checkCicdProcessStep();

  const failed = checks.filter((c) => !c.ok);
  // eslint-disable-next-line no-console
  console.log(
    `\n[process-spike] ${checks.length - failed.length}/${checks.length} checks passed`,
  );
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  // eslint-disable-next-line no-console
  console.error("[process-spike] failed:", err);
  process.exit(1);
});
