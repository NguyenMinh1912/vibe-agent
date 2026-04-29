import "server-only";

import type { AgentEventDTO, SendAgentMessageInput } from "@/lib/validations/session-schema";

import { AgentEventBus } from "./event-bus";
import { AgentEventStore } from "./event-store";
import { ProcessLauncher } from "./process-launcher";
import { reconcileRunningSessions as reconcileWithDeps } from "./reconciler";
import { RunRegistry } from "./run-registry";
import { AgentRunner } from "./runner";
import type { AgentEventListener } from "./agent.types";

export { resumeAgentInTerminal } from "./terminal-resume";

// Composition root. Singletons are module-level (same lifetime as the
// pre-refactor `Map`s in agent.ts) so the in-memory listener and run
// state survives across requests.
const bus = new AgentEventBus();
const store = new AgentEventStore(bus);
const registry = new RunRegistry();
const launcher = new ProcessLauncher();
const runner = new AgentRunner({ bus, store, registry, launcher });

export function subscribeAgent(
  sessionId: string,
  listener: AgentEventListener,
): () => void {
  return bus.subscribe(sessionId, listener);
}

export function getAgentHistory(sessionId: string): Promise<AgentEventDTO[]> {
  return store.history(sessionId);
}

export function persistAndBroadcast(
  sessionId: string,
  rawEvent: unknown,
): Promise<void> {
  return store.append(sessionId, rawEvent);
}

export function isAgentRunning(sessionId: string): boolean {
  return runner.isRunning(sessionId);
}

export function cancelAgentRun(sessionId: string): Promise<void> {
  return runner.cancel(sessionId);
}

export function sendAgentMessage(
  sessionId: string,
  input: SendAgentMessageInput,
): Promise<void> {
  return runner.start(sessionId, input);
}

export function reconcileRunningSessions(): Promise<void> {
  return reconcileWithDeps({ runner, store });
}
