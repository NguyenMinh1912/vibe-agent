import type { ChildProcess } from "node:child_process";

import type { AgentEventDTO } from "@/lib/validations/session-schema";

export type AgentEventListener = (event: AgentEventDTO) => void;

export type RunHandle = {
  tmuxName: string;
  tail: ChildProcess;
  exitPollTimer: ReturnType<typeof setInterval>;
  cancelled: boolean;
};

export interface IAgentEventBus {
  subscribe(sessionId: string, listener: AgentEventListener): () => void;
  broadcast(sessionId: string, event: AgentEventDTO): void;
}

export interface IAgentEventStore {
  append(
    sessionId: string,
    rawEvent: unknown,
    ndjsonOffset?: number,
  ): Promise<void>;
  history(sessionId: string): Promise<AgentEventDTO[]>;
}

export interface IRunRegistry {
  register(sessionId: string, handle: RunHandle): void;
  get(sessionId: string): RunHandle | undefined;
  isRunning(sessionId: string): boolean;
  remove(sessionId: string): void;
}
