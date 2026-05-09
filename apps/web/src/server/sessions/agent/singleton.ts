import "server-only";

import { AgentEventBus } from "./event-bus";
import { AgentEventStore } from "./event-store";
import { RunRegistry } from "./run-registry";
import { AgentRunner } from "./runner";

/**
 * Module-level singletons that own the web app's in-memory agent
 * runtime state — the SSE listener bus, the per-session write queue
 * (event store), the subscription tracker (registry), and the runner
 * orchestration that consumes the host's `agent-events` WS stream.
 *
 * Extracted so other modules in this folder (e.g. the outbox-ingest
 * route) can broadcast onto the same bus without importing through
 * `index.ts` and triggering a circular import.
 */
const bus = new AgentEventBus();
const store = new AgentEventStore(bus);
const registry = new RunRegistry();
const runner = new AgentRunner({ bus, store, registry });

export function getAgentBus(): AgentEventBus {
  return bus;
}

export function getAgentStore(): AgentEventStore {
  return store;
}

export function getAgentRegistry(): RunRegistry {
  return registry;
}

export function getAgentRunner(): AgentRunner {
  return runner;
}
