import type { AgentEventDTO } from "@/lib/validations/session-schema";

export type AgentEventListener = (event: AgentEventDTO) => void;

export type RunHandle = {
  tmuxName: string;
  /**
   * Aborts the underlying `streamAgentOutput` iteration. Used as a
   * defensive escape hatch (process shutdown). On cancel we just kill
   * the tmux session and let the host's exit-poll emit the exit chunk
   * naturally, so this doesn't need to be aborted in the normal path.
   */
  abort: AbortController;
  cancelled: boolean;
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
