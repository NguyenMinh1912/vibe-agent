import type { AgentRuntimeId } from "@vibe/host-protocol";

import type { InteractiveCliAdapter } from "./adapter";
import { claudeAdapter } from "./claude";
import { codexAdapter } from "./codex";

/**
 * Registry of interactive-CLI adapters, keyed by runtime id. This is the
 * single extension seam: adding a new coding CLI = one new adapter file +
 * one enum value + one `register()` call here. The same pattern backs the
 * `CodingAgentRuntime` registry and the `@vibe/scm` providers.
 */
const adapters = new Map<string, InteractiveCliAdapter>();

function register(adapter: InteractiveCliAdapter): void {
  adapters.set(adapter.id, adapter);
}

register(claudeAdapter);
register(codexAdapter);

/**
 * Resolve the interactive-CLI adapter for a runtime, or undefined when the
 * runtime is not an interactive CLI (e.g. "sdk"). Dispatch points key off
 * "is this an interactive-CLI runtime" by checking this for a defined value.
 */
export function getCliAdapter(
  runtimeId: AgentRuntimeId | string | null | undefined,
): InteractiveCliAdapter | undefined {
  if (!runtimeId) return undefined;
  return adapters.get(runtimeId);
}

/** True when a runtime is handled by an interactive-CLI adapter. */
export function isInteractiveCliRuntime(
  runtimeId: AgentRuntimeId | string | null | undefined,
): boolean {
  return getCliAdapter(runtimeId) !== undefined;
}
