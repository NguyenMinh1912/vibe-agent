import type { CicdStepInput } from "@vibe/host-protocol";

/**
 * The parsed step shapes the host runtime accepts. Lives in its own
 * tiny module so `run-controller`, `step-lifecycle`, and `failure-state`
 * can all import the type without dragging in a circular reference via
 * the run-controller file.
 *
 * Aliased to `CicdStepInput` so adding a new step kind to the RPC
 * schema automatically widens the type — no edits here required.
 */
export type ParsedStep = CicdStepInput;
