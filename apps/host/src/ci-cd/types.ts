import type {
  CicdScriptStepInput,
  CicdSshStepInput,
} from "@vibe/host-protocol";

/**
 * The two parsed step shapes the host runtime accepts. Lives in its own
 * tiny module so `run-controller`, `step-lifecycle`, and `failure-state`
 * can all import the type without dragging in a circular reference via
 * the run-controller file.
 */
export type ParsedStep = CicdScriptStepInput | CicdSshStepInput;
