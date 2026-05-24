import { createCicdLogger } from "../log";
import type { ParsedStep } from "../types";

const log = createCicdLogger("ci-cd-dag");

/**
 * Generic DAG scheduler for CI/CD step execution. Walks the topology
 * declared by each step's `dependsOn`, dispatching up to `maxParallel`
 * ready nodes concurrently. Per-node lifecycle:
 *
 *   pending  → indegree > 0, waiting on a dependency to terminate.
 *   ready    → indegree 0, queued to run.
 *   running  → executor invoked, awaiting result.
 *   <outcome> → success | failed | skipped | cancelled.
 *
 * Propagation rules when a node terminates:
 *  - For each dependent: decrement indegree. When it hits 0, decide
 *    whether the dependent becomes `ready` or short-circuits to
 *    `skipped`.
 *  - A dependent is skipped when *any* of its dependencies ended in
 *    a "blocking" state. A dependency is blocking when it failed
 *    without `continueOnError`, or when it was itself skipped /
 *    cancelled. (Cancel propagates through the entire downstream
 *    transitive closure.)
 *
 * The scheduler is intentionally strategy-agnostic — it knows nothing
 * about ProcessHost, the SDK, or events. Callers wire those through
 * the `runNode` and `markSkipped` callbacks.
 */

export type DagNodeOutcome = "success" | "failed" | "skipped" | "cancelled";

export type DagNode = {
  /** Stable id within the workflow. */
  id: string;
  /** 0-based index in the YAML step list. Used as a deterministic tiebreaker. */
  index: number;
  step: ParsedStep;
};

export type DagScheduleInput = {
  nodes: DagNode[];
  /** Max nodes running concurrently. 1 = strictly sequential. */
  maxParallel: number;
  /**
   * Fires when the run is cancelled. Already-running nodes are expected
   * to honour it; the scheduler additionally marks every still-pending
   * node as `cancelled` and emits via `markSkipped`.
   */
  parentAbort: AbortSignal;
  /**
   * Executor — invoked for each node whose dependencies are all in a
   * non-blocking terminal state. The promise resolves with the node's
   * outcome (any thrown error is treated as `failed`). The callback
   * MUST emit its own step_started + step_finished events; the
   * scheduler doesn't touch those.
   */
  runNode: (node: DagNode) => Promise<DagNodeOutcome>;
  /**
   * Invoked for nodes the scheduler short-circuits to `skipped` /
   * `cancelled` without ever running. Implementations typically emit a
   * synthetic step_finished event. `reason` is for logging only.
   */
  markSkipped: (
    node: DagNode,
    outcome: "skipped" | "cancelled",
    reason: string,
  ) => void;
};

export type DagScheduleResult = {
  outcomes: Map<string, DagNodeOutcome>;
  /** The lowest-index failed node's exit code path, or null if all passed. */
  hadFailure: boolean;
  hadCancellation: boolean;
};

export async function scheduleDag(
  input: DagScheduleInput,
): Promise<DagScheduleResult> {
  const byId = new Map<string, DagNode>();
  for (const n of input.nodes) byId.set(n.id, n);

  // dependents[id] = list of node ids that wait on `id`.
  const dependents = new Map<string, string[]>();
  // indegree[id] = remaining unmet dependencies.
  const indegree = new Map<string, number>();
  for (const n of input.nodes) {
    indegree.set(n.id, n.step.dependsOn.length);
    for (const dep of n.step.dependsOn) {
      const list = dependents.get(dep) ?? [];
      list.push(n.id);
      dependents.set(dep, list);
    }
  }

  const outcomes = new Map<string, DagNodeOutcome>();
  // Lower index wins on equal readiness — preserves YAML order for
  // sequential workflows and gives matrix/parallel a stable spawn
  // order for log readability.
  const ready: DagNode[] = [];
  const queueReady = (n: DagNode): void => {
    insertSortedByIndex(ready, n);
  };

  for (const n of input.nodes) {
    if (indegree.get(n.id) === 0) queueReady(n);
  }

  const running = new Map<string, Promise<DagNodeOutcome>>();
  const completionStream = new SignalStream();

  let hadFailure = false;
  let hadCancellation = false;

  const markTerminal = (
    node: DagNode,
    outcome: DagNodeOutcome,
    reason: string,
  ): void => {
    outcomes.set(node.id, outcome);
    if (outcome === "failed") hadFailure = true;
    if (outcome === "cancelled") hadCancellation = true;
    log.info("node terminal", {
      id: node.id,
      outcome,
      reason,
      remaining: input.nodes.length - outcomes.size,
    });
    propagate(node);
  };

  const propagate = (node: DagNode): void => {
    const downstream = dependents.get(node.id) ?? [];
    for (const childId of downstream) {
      const remaining = (indegree.get(childId) ?? 0) - 1;
      indegree.set(childId, remaining);
      if (remaining > 0) continue;
      const child = byId.get(childId);
      if (!child) continue;
      if (outcomes.has(child.id)) continue;
      // Decide ready vs short-circuit-to-skipped.
      const blocking = findBlockingDependency(child, outcomes, byId);
      if (blocking) {
        input.markSkipped(child, "skipped", blocking);
        markTerminal(child, "skipped", blocking);
      } else {
        queueReady(child);
      }
    }
  };

  const propagateCancelFromRoots = (): void => {
    // Mark every still-pending / ready node as cancelled in one sweep.
    // Running nodes are expected to observe `parentAbort` and resolve
    // on their own.
    while (ready.length > 0) {
      const node = ready.shift()!;
      if (outcomes.has(node.id)) continue;
      input.markSkipped(node, "cancelled", "run cancelled");
      markTerminal(node, "cancelled", "run cancelled");
    }
    for (const node of input.nodes) {
      if (outcomes.has(node.id)) continue;
      if (running.has(node.id)) continue;
      input.markSkipped(node, "cancelled", "run cancelled");
      markTerminal(node, "cancelled", "run cancelled");
    }
  };

  const onAbort = (): void => {
    log.info("cancel observed, sweeping pending nodes", {
      total: input.nodes.length,
      done: outcomes.size,
      running: running.size,
    });
    propagateCancelFromRoots();
    completionStream.signal();
  };
  if (input.parentAbort.aborted) onAbort();
  else input.parentAbort.addEventListener("abort", onAbort, { once: true });

  try {
    // Main loop: drain ready while keeping running ≤ maxParallel; await
    // any completion; repeat until both are empty.
    while (ready.length > 0 || running.size > 0) {
      while (ready.length > 0 && running.size < input.maxParallel) {
        const node = ready.shift()!;
        if (outcomes.has(node.id)) continue;
        const promise = (async () => {
          try {
            return await input.runNode(node);
          } catch (err) {
            log.error("runNode threw", err, { id: node.id });
            return "failed" as DagNodeOutcome;
          }
        })();
        running.set(node.id, promise);
        // Schedule the terminal bookkeeping; let the outer loop wait
        // for *any* running promise via `completionStream`.
        void promise.then((outcome) => {
          running.delete(node.id);
          markTerminal(node, outcome, "runNode resolved");
          completionStream.signal();
        });
      }

      if (running.size === 0 && ready.length === 0) break;
      await completionStream.wait();
    }
  } finally {
    input.parentAbort.removeEventListener?.("abort", onAbort);
  }

  return { outcomes, hadFailure, hadCancellation };
}

// ---- Internals ------------------------------------------------------

function findBlockingDependency(
  node: DagNode,
  outcomes: Map<string, DagNodeOutcome>,
  byId: Map<string, DagNode>,
): string | null {
  for (const depId of node.step.dependsOn) {
    const outcome = outcomes.get(depId);
    if (outcome === "cancelled") {
      return `dependency '${depId}' was cancelled`;
    }
    if (outcome === "skipped") {
      return `dependency '${depId}' was skipped`;
    }
    if (outcome === "failed") {
      const dep = byId.get(depId);
      if (!dep?.step.continueOnError) {
        return `dependency '${depId}' failed`;
      }
    }
  }
  return null;
}

function insertSortedByIndex(list: DagNode[], node: DagNode): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid]!.index <= node.index) lo = mid + 1;
    else hi = mid;
  }
  list.splice(lo, 0, node);
}

/**
 * Tiny "wake me when something happens" primitive. Each `signal()` lets
 * the next pending `wait()` resolve. Simpler than chaining Promise.race
 * across a moving set of running promises.
 */
class SignalStream {
  private pending: Array<() => void> = [];
  signal(): void {
    const next = this.pending.shift();
    if (next) next();
  }
  wait(): Promise<void> {
    return new Promise((resolve) => this.pending.push(resolve));
  }
}
