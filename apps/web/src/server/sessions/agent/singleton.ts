import "server-only";

import { AgentEventBus } from "./event-bus";
import { AgentEventStore } from "./event-store";
import { RunRegistry } from "./run-registry";
import { AgentRunner } from "./runner";

/**
 * Process-wide singletons that own the web app's in-memory agent
 * runtime state — the listener bus, the per-session write queue
 * (event store), the subscription tracker (registry), and the runner
 * orchestration that consumes the host's `agent-events` WS stream.
 *
 * Pinned to `globalThis` for the same reason
 * `host-agent/registry.ts` does it: in dev the custom server
 * (`apps/web/server.ts`, loaded by tsx) and Next.js's compiled route
 * bundles use separate module resolvers, so without this each side
 * gets its own bus instance. The WS handler subscribes to bus A while
 * `ingestAgentEvents` (a Next.js route) and the agent runner
 * (invoked from a Next.js action handler) broadcast to bus B — and no
 * live agent event ever reaches the browser. Production
 * single-loader builds don't hit this; the global cache is free there.
 */
const SINGLETONS_SYMBOL = Symbol.for("vibe.sessions.agent.singletons");

type AgentSingletons = {
  bus: AgentEventBus;
  store: AgentEventStore;
  registry: RunRegistry;
  runner: AgentRunner;
};

type GlobalWithSingletons = {
  [SINGLETONS_SYMBOL]?: AgentSingletons;
};

function getSingletons(): AgentSingletons {
  const g = globalThis as GlobalWithSingletons;
  if (!g[SINGLETONS_SYMBOL]) {
    const bus = new AgentEventBus();
    const store = new AgentEventStore(bus);
    const registry = new RunRegistry();
    const runner = new AgentRunner({ bus, store, registry });
    g[SINGLETONS_SYMBOL] = { bus, store, registry, runner };
  }
  return g[SINGLETONS_SYMBOL];
}

export function getAgentBus(): AgentEventBus {
  return getSingletons().bus;
}

export function getAgentStore(): AgentEventStore {
  return getSingletons().store;
}

export function getAgentRegistry(): RunRegistry {
  return getSingletons().registry;
}

export function getAgentRunner(): AgentRunner {
  return getSingletons().runner;
}
