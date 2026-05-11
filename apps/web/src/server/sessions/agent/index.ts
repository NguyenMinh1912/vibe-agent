import "server-only";

import type { AgentEventDTO, SendAgentMessageInput } from "@/lib/validations/session-schema";

import { reconcileRunningSessions as reconcileWithDeps } from "./reconciler";
import {
  getAgentBus,
  getAgentRunner,
  getAgentStore,
} from "./singleton";
import type { AgentEventListener, AgentHistoryPage } from "./agent.types";

export { resumeAgentInTerminal } from "./terminal-resume";

// The bus / store / runner singletons live in `./singleton` so other
// modules in this folder (e.g. ingest.ts) can broadcast on the same bus
// without circular-importing through this barrel. This file is now a
// thin facade: the high-level functions everyone outside the folder
// calls.

export function subscribeAgent(
  sessionId: string,
  listener: AgentEventListener,
): () => void {
  return getAgentBus().subscribe(sessionId, listener);
}

export function getAgentHistory(sessionId: string): Promise<AgentEventDTO[]> {
  return getAgentStore().history(sessionId);
}

export function getAgentHistoryPage(
  sessionId: string,
  limit: number,
  beforeSeq?: number,
): Promise<AgentHistoryPage> {
  return getAgentStore().historyPage(sessionId, limit, beforeSeq);
}

export function persistAndBroadcast(
  sessionId: string,
  rawEvent: unknown,
): Promise<void> {
  return getAgentStore().append(sessionId, rawEvent);
}

export function isAgentRunning(sessionId: string): boolean {
  return getAgentRunner().isRunning(sessionId);
}

export function cancelAgentRun(sessionId: string): Promise<void> {
  return getAgentRunner().cancel(sessionId);
}

export function sendAgentMessage(
  sessionId: string,
  input: SendAgentMessageInput,
): Promise<void> {
  return getAgentRunner().start(sessionId, input);
}

export function reconcileRunningSessions(opts: {
  hostId?: string | null;
} = {}): Promise<void> {
  return reconcileWithDeps({ runner: getAgentRunner(), hostId: opts.hostId });
}
