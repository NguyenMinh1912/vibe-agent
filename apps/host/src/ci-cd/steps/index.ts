/**
 * CI/CD step strategy registry bootstrap. Imported once from
 * `apps/host/src/ci-cd/runtime.ts` so the registry is populated before
 * any incoming RPC can request a step kind.
 *
 * Adding a new step kind: write `./<kind>.ts` exporting a
 * `StepStrategy<"...">`, then add a `registerStep(...)` line here.
 * No other host-side file needs to change.
 */

import { registerStep } from "./registry";
import { scriptStepStrategy } from "./script";
import { sshStepStrategy } from "./ssh";

registerStep(scriptStepStrategy);
registerStep(sshStepStrategy);

export { getStep, hasStep, registerStep, __resetRegistryForTests } from "./registry";
export type {
  StepKind,
  StepStartInput,
  StepStartOutput,
  StepStrategy,
} from "./types";
