import type { AgentEventDTO } from "@/lib/validations/session-schema";

export type AgentEventListener = (event: AgentEventDTO) => void;

export type RunHandle = {
  /**
   * Aborts the underlying `streamAgentRun` iteration. Used as a
   * defensive escape hatch (process shutdown). Cancellation flows
   * through the host runtime now, so the runner doesn't need a local
   * `cancelled` flag here — the host emits a `run_status` chunk with
   * status=cancelled when it detects the registry's cancelled bit on
   * exit.
   */
  abort: AbortController;
};

export interface IAgentEventBus {
  subscribe(sessionId: string, listener: AgentEventListener): () => void;
  broadcast(sessionId: string, event: AgentEventDTO): void;
}

export type AgentHistoryPage = {
  events: AgentEventDTO[];
  hasMore: boolean;
};

export interface IAgentEventStore {
  append(
    sessionId: string,
    rawEvent: unknown,
    ndjsonOffset?: number,
    eventId?: string,
  ): Promise<void>;
  history(sessionId: string): Promise<AgentEventDTO[]>;
  historyPage(
    sessionId: string,
    limit: number,
    beforeSeq?: number,
  ): Promise<AgentHistoryPage>;
}

export interface IRunRegistry {
  register(sessionId: string, handle: RunHandle): void;
  get(sessionId: string): RunHandle | undefined;
  isRunning(sessionId: string): boolean;
  remove(sessionId: string): void;
}
