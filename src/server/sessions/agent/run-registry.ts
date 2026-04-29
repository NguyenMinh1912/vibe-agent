import "server-only";

import type { IRunRegistry, RunHandle } from "./agent.types";

export class RunRegistry implements IRunRegistry {
  private readonly runs = new Map<string, RunHandle>();

  register(sessionId: string, handle: RunHandle): void {
    this.runs.set(sessionId, handle);
  }

  get(sessionId: string): RunHandle | undefined {
    return this.runs.get(sessionId);
  }

  isRunning(sessionId: string): boolean {
    return this.runs.has(sessionId);
  }

  remove(sessionId: string): void {
    this.runs.delete(sessionId);
  }
}
