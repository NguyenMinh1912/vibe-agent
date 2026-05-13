import { chmod, mkdir, readdir, rm, writeFile } from "node:fs/promises";

import type {
  CicdSshCredentialInput,
  CicdSshStepInput,
} from "@vibe/host-protocol";

import {
  CI_CD_KEYS_ROOT,
  ciCdSshKeyDir,
  ciCdSshKeyPath,
} from "./paths";

/**
 * SSH-credential temp-file management for CI/CD runs. Per-step keys live
 * under `/tmp/vibe-ci-keys/<runId>/<stepRunId>.key` (mode 0600); the
 * runId-scoped directory is wiped on run finalize *and* by the boot-time
 * sweep so a crash mid-run can't leak material indefinitely.
 *
 * Also owns the SSH command-line construction since the credential
 * details and the on-disk key path are concerns of the same module.
 */

export async function writeSshKeyfileIfNeeded(
  runId: string,
  stepRunId: string,
  credential: CicdSshCredentialInput,
): Promise<void> {
  if (credential.authType !== "key") return;
  const dir = ciCdSshKeyDir(runId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const keyPath = ciCdSshKeyPath(runId, stepRunId);
  await writeFile(keyPath, credential.secret, { mode: 0o600 });
  await chmod(keyPath, 0o600);
}

/**
 * Remove `/tmp/vibe-ci-keys/<runId>` recursively. Called on run
 * finalize *and* by the reconciler's startup sweep for orphan dirs.
 */
export async function removeCredentialTempfiles(runId: string): Promise<void> {
  await rm(ciCdSshKeyDir(runId), { recursive: true, force: true }).catch(
    () => undefined,
  );
}

/**
 * Drop any `/tmp/vibe-ci-keys/<runId>` directory whose runId is not in
 * `activeRunIds`. Runs once on boot from the reconciler so a crash
 * mid-run doesn't leave a key file lying around indefinitely.
 */
export async function sweepCredentialTempfiles(
  activeRunIds: Set<string>,
): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(CI_CD_KEYS_ROOT);
  } catch {
    return; // dir doesn't exist yet — nothing to sweep
  }
  await Promise.all(
    entries.map(async (entry) => {
      if (activeRunIds.has(entry)) return;
      await rm(`${CI_CD_KEYS_ROOT}/${entry}`, {
        recursive: true,
        force: true,
      }).catch(() => undefined);
    }),
  );
}

export function buildSshCommand(input: {
  runId: string;
  stepRunId: string;
  step: CicdSshStepInput;
  credential: CicdSshCredentialInput;
}): string {
  const { step, credential } = input;
  const remoteEnvPrelude = step.env
    ? Object.entries(step.env)
        .map(([k, v]) => `export ${k}=${shellSingleQuote(v)}; `)
        .join("")
    : "";
  const cdPrelude = step.workingDir
    ? `cd ${shellSingleQuote(step.workingDir)}; `
    : "";
  const remoteScript = `${remoteEnvPrelude}${cdPrelude}${step.script}`;

  const target = `${credential.user}@${credential.host}`;
  const commonArgs = [
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "BatchMode=yes",
    "-p",
    String(credential.port),
  ];

  if (credential.authType === "key") {
    const keyPath = ciCdSshKeyPath(input.runId, input.stepRunId);
    return [
      "ssh",
      "-i",
      shellSingleQuote(keyPath),
      ...commonArgs,
      target,
      shellSingleQuote(remoteScript),
    ].join(" ");
  }
  // Password auth via sshpass; password fed via env to keep it off
  // argv (so `ps` listings don't reveal it).
  return [
    `SSHPASS=${shellSingleQuote(credential.secret)}`,
    "sshpass",
    "-e",
    "ssh",
    ...commonArgs,
    target,
    shellSingleQuote(remoteScript),
  ].join(" ");
}

/**
 * POSIX single-quote escape. Exported because `tmux-step` reuses it
 * for its `wrapShellWithSentinel` env preludes. Phase 3 will dedupe
 * against the existing `agent/shell-quote.ts` helper.
 */
export function shellSingleQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
