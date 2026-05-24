import type { CicdConditionStepInput } from "@vibe/host-protocol";

import type { InProcessRunner } from "../../process/types";

import { evaluate, type EvalContext } from "./condition-eval";

/**
 * Build the in-process runner for a `condition` step.
 *
 * The runner evaluates `step.if` against a context made of
 * `{ env, steps[id] }`, then asks the controller to skip the un-taken
 * branch's step ids. We do NOT emit `step_finished` from here — that
 * stays in the repo layer (called by the controller's `applySkip`
 * callback) so the strategy doesn't have to import the repo.
 *
 * Output payload:
 *   { taken: "then" | "else" | null, skipped: string[], error?: string }
 *
 * `taken: null` only happens when the expression failed to parse /
 * evaluate; in that case the condition step itself exits 1 (treated
 * as failed). The wired-up branches are NOT skipped on parse failure
 * — they receive the failure cascade through the normal DAG
 * propagation (their dependency on this condition step failed without
 * continueOnError, so they're marked skipped by the scheduler).
 */
export type ConditionStepStates = ReadonlyMap<
  string,
  { status: string; exitCode: number | null; stepRunId: string }
>;

export type ConditionRunnerInput = {
  step: CicdConditionStepInput;
  /**
   * Snapshot of (id → state) for every step in the run, captured at
   * runner-build time. We snapshot rather than re-query inside the
   * runner so the controller (which has access to the repo) owns the
   * data-fetching concern.
   */
  stepsById: ConditionStepStates;
  /**
   * Invoked with the step ids that should be marked skipped because
   * the condition took the *other* branch. Controller emits the
   * step_finished events.
   */
  applySkip: (stepRunIds: string[], branch: "then" | "else") => void;
  /**
   * Env vars exposed to the expression as `env.*`. Defaults to
   * `process.env`; tests inject a fixed map.
   */
  env?: Record<string, string | undefined>;
};

export function createConditionRunner(input: ConditionRunnerInput): InProcessRunner {
  return async ({ signal, log }) => {
    if (signal.aborted) {
      log(`[condition] aborted before eval\n`);
      return { code: 137, signal: "SIGKILL", output: { taken: null } };
    }

    const stepsCtx: EvalContext = {};
    for (const [id, row] of input.stepsById) {
      stepsCtx[id] = {
        status: row.status,
        exitCode: row.exitCode,
      };
    }
    const ctx: EvalContext = {
      env: input.env ?? process.env,
      steps: stepsCtx,
    };

    log(`[condition] evaluating: ${truncate(input.step.if, 1000)}\n`);
    const result = evaluate(input.step.if, ctx);
    if (!result.ok) {
      log(`[condition] error: ${result.error}\n`);
      return {
        code: 1,
        signal: null,
        output: { taken: null, error: result.error },
      };
    }

    const taken: "then" | "else" = result.value ? "then" : "else";
    const keptIds = taken === "then" ? input.step.then : input.step.else;
    const skipBranchIds = taken === "then" ? input.step.else : input.step.then;
    log(`[condition] → ${result.value} → taking '${taken}'\n`);
    if (keptIds.length > 0) {
      log(`[condition] keeping: ${keptIds.join(", ")}\n`);
    }
    if (skipBranchIds.length > 0) {
      log(`[condition] skipping: ${skipBranchIds.join(", ")}\n`);
    }

    const skipRunIds: string[] = [];
    for (const id of skipBranchIds) {
      const row = input.stepsById.get(id);
      if (!row) {
        log(`[condition] warn: skip target '${id}' not found in step state\n`);
        continue;
      }
      if (isTerminal(row.status)) {
        log(`[condition] skip target '${id}' already terminal (${row.status})\n`);
        continue;
      }
      skipRunIds.push(row.stepRunId);
    }
    if (skipRunIds.length > 0) {
      input.applySkip(skipRunIds, taken === "then" ? "else" : "then");
    }

    return {
      code: 0,
      signal: null,
      output: {
        taken,
        skipped: skipBranchIds,
        kept: keptIds,
      },
    };
  };
}

// ---- Internals ------------------------------------------------------

function isTerminal(status: string): boolean {
  return (
    status === "success" ||
    status === "failed" ||
    status === "skipped" ||
    status === "cancelled"
  );
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
