import type { CicdParallelStepInput } from "@vibe/host-protocol";

import type { InProcessRunner } from "../../process/types";
import * as repo from "../repository";

/**
 * Build the in-process runner for a `parallel` join step. The runner
 * polls `cicd_step_state` until every listed child id is in a
 * terminal status, then exits with the aggregate code.
 *
 * Aggregate rules:
 *   - all children succeeded   → exit 0
 *   - any child failed (regardless of continueOnError) → exit 1
 *   - any child cancelled      → exit 137
 *   - any child skipped + no other failures → exit 0 (consistent
 *     with how a condition step's branch-skipping cascades)
 *
 * Children are scheduled by the DAG scheduler as siblings of the
 * parallel wrapper — they share the wrapper's `dependsOn`, so they
 * become ready at the same time as the wrapper. The wrapper just
 * blocks on their completion.
 */

const POLL_INTERVAL_MS = 200;

export function createParallelRunner(input: {
  runId: string;
  step: CicdParallelStepInput;
}): InProcessRunner {
  return async ({ signal, log }) => {
    log(
      `[parallel] joining ${input.step.children.length} children: ${input.step.children.join(", ")}\n`,
    );

    const childIds = input.step.children;
    if (childIds.length === 0) {
      return { code: 0, signal: null, output: { children: [] } };
    }

    while (!signal.aborted) {
      const states = repo.getStepStates(input.runId);
      const byId = new Map<string, (typeof states)[number]>();
      for (const row of states) {
        const id = idFromStepJson(row.stepJson);
        if (id != null) byId.set(id, row);
      }
      const childRows = childIds.map((id) => byId.get(id));
      const allTerminal = childRows.every(
        (r) => r != null && isTerminal(r.status),
      );
      if (allTerminal) {
        const summary = childRows.map((row, ix) => ({
          id: childIds[ix]!,
          status: row?.status ?? "unknown",
          exitCode: row?.exitCode ?? null,
        }));
        const anyCancelled = summary.some((s) => s.status === "cancelled");
        const anyFailed = summary.some((s) => s.status === "failed");
        const lines = summary
          .map((s) => `  - ${s.id}: ${s.status}${s.exitCode != null ? ` (exit ${s.exitCode})` : ""}`)
          .join("\n");
        log(`[parallel] all children terminal\n${lines}\n`);
        if (anyCancelled) {
          return {
            code: 137,
            signal: "SIGKILL",
            output: { children: summary, aggregate: "cancelled" },
          };
        }
        if (anyFailed) {
          return {
            code: 1,
            signal: null,
            output: { children: summary, aggregate: "failed" },
          };
        }
        return {
          code: 0,
          signal: null,
          output: { children: summary, aggregate: "success" },
        };
      }
      await sleep(POLL_INTERVAL_MS, signal);
    }

    log(`[parallel] aborted while waiting for children\n`);
    return {
      code: 137,
      signal: "SIGKILL",
      output: { aggregate: "cancelled" },
    };
  };
}

// ---- Internals ------------------------------------------------------

function idFromStepJson(json: string): string | null {
  try {
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === "object" && typeof parsed.id === "string") {
      return parsed.id;
    }
    return null;
  } catch {
    return null;
  }
}

function isTerminal(status: string): boolean {
  return (
    status === "success" ||
    status === "failed" ||
    status === "skipped" ||
    status === "cancelled"
  );
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
