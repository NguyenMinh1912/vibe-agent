import { createCicdLogger } from "../log";

import type { StepKind, StepStrategy } from "./types";

const log = createCicdLogger("ci-cd-step-registry");

/**
 * Process-wide registry of step strategies. Populated by `./index.ts`
 * at module-load time so the map is ready before the first RPC.
 *
 * Adding a new step kind:
 *  1. Create `apps/host/src/ci-cd/steps/<kind>.ts` exporting a
 *     `StepStrategy<"...">`.
 *  2. Add a single `registerStep(<kindStrategy>)` line in
 *     `./index.ts`.
 * No other host-side file needs to change.
 */

const registry = new Map<StepKind, StepStrategy>();

export function registerStep<K extends StepKind>(strategy: StepStrategy<K>): void {
  if (registry.has(strategy.kind)) {
    throw new Error(
      `StepStrategy for kind '${strategy.kind}' is already registered`,
    );
  }
  log.debug("registered", { kind: strategy.kind });
  // Variance: `StepStrategy<K>` is invariant in K because K appears in
  // an input position. The cast is sound because the registry only
  // hands the strategy back via `getStep(kind)` and is invoked with a
  // matching narrowed step (enforced at the dispatch site in
  // `process-step.ts`).
  registry.set(strategy.kind, strategy as unknown as StepStrategy);
}

export function getStep(kind: StepKind): StepStrategy {
  const strategy = registry.get(kind);
  if (!strategy) {
    throw new Error(
      `No StepStrategy registered for kind '${kind}'. ` +
        `Did the host runtime forget to import './steps'?`,
    );
  }
  return strategy;
}

export function hasStep(kind: string): boolean {
  return registry.has(kind as StepKind);
}

/** Test seam — drop every registration. */
export function __resetRegistryForTests(): void {
  registry.clear();
}
