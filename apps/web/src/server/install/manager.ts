import "server-only";

import type {
  InstallJobDTO,
  InstallJobStatus,
  InstallLogStream,
  InstallMethod,
  InstallOptions,
} from "@/lib/validations/install-job-schema";

import {
  appendInstallJobLog,
  findInstallJobById,
  insertInstallJob,
  listInstallJobLogs,
  toInstallJobDTO,
  updateInstallJob,
} from "./install-job.repository";
import { getInstallStrategy } from "./methods";
import type { InstallStrategyContext, InstallStrategyHandle } from "./methods";

/** Event broadcast on the SSE stream. */
export type InstallJobEvent =
  | { type: "log"; stream: InstallLogStream; data: string; timestamp: string }
  | { type: "status"; status: InstallJobStatus; childPid: string | null; error: string | null };

type Subscriber = (event: InstallJobEvent) => void;

type RunningJob = {
  jobId: string;
  status: InstallJobStatus;
  childPid: string | null;
  error: string | null;
  cancelled: boolean;
  handle: InstallStrategyHandle | null;
  subscribers: Set<Subscriber>;
};

class LocalInstallManager {
  private readonly jobs = new Map<string, RunningJob>();

  async startJob(args: {
    hostId: string;
    method: InstallMethod;
    options: InstallOptions;
    createdBy: string | null;
    hostKey: string;
    webUrl: string;
  }): Promise<InstallJobDTO> {
    const row = await insertInstallJob({
      hostId: args.hostId,
      method: args.method,
      status: "running",
      options: args.options,
      createdBy: args.createdBy,
      startedAt: new Date(),
    });

    const running: RunningJob = {
      jobId: row.id,
      status: "running",
      childPid: null,
      error: null,
      cancelled: false,
      handle: null,
      subscribers: new Set(),
    };
    this.jobs.set(row.id, running);

    const ctx = this.buildStrategyContext(
      running,
      args.hostId,
      args.hostKey,
      args.webUrl,
    );
    const strategy = getInstallStrategy(args.method);
    try {
      running.handle = strategy(ctx, args.options);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.recordTerminal(running, "failed", { error: message });
    }

    return toInstallJobDTO({ ...row, status: running.status });
  }

  /**
   * Subscribe to live events for `jobId`. Returns an unsubscribe fn.
   * Replays buffered DB logs first so an SSE client always sees the
   * full timeline even after a reconnect.
   */
  async subscribe(
    jobId: string,
    cb: Subscriber,
  ): Promise<{ unsubscribe: () => void } | null> {
    const row = await findInstallJobById(jobId);
    if (!row) return null;

    const logs = await listInstallJobLogs(jobId);
    for (const log of logs) {
      cb({
        type: "log",
        stream: log.stream as InstallLogStream,
        data: log.data,
        timestamp: log.timestamp.toISOString(),
      });
    }
    cb({
      type: "status",
      status: row.status as InstallJobStatus,
      childPid: row.childPid,
      error: row.error,
    });

    const running = this.jobs.get(jobId);
    if (!running) {
      // Job is already terminal — nothing more to deliver.
      return {
        unsubscribe: () => {},
      };
    }
    running.subscribers.add(cb);
    return {
      unsubscribe: () => running.subscribers.delete(cb),
    };
  }

  async cancel(jobId: string): Promise<boolean> {
    const running = this.jobs.get(jobId);
    if (!running) return false;
    running.cancelled = true;
    running.handle?.kill();
    return true;
  }

  async getJob(jobId: string): Promise<InstallJobDTO | null> {
    const row = await findInstallJobById(jobId);
    return row ? toInstallJobDTO(row) : null;
  }

  private buildStrategyContext(
    running: RunningJob,
    hostId: string,
    hostKey: string,
    webUrl: string,
  ): InstallStrategyContext {
    return {
      hostId,
      hostKey,
      webUrl,
      log: (stream, data) => void this.appendLog(running, stream, data),
      onSpawn: (pid) => void this.recordSpawn(running, String(pid)),
      markSucceeded: () =>
        void this.recordTerminal(running, "succeeded", { error: null }),
      fail: (message) =>
        void this.recordTerminal(running, "failed", { error: message }),
      cancel: () => void this.recordTerminal(running, "cancelled", {}),
      onExit: (cleanExit, error) => {
        if (running.cancelled) {
          void this.recordTerminal(running, "cancelled", {});
          return;
        }
        // Only finalise on exit if the strategy hadn't already
        // marked success via `markSucceeded` — long-lived process
        // strategies declare success while the child is still alive
        // and treat a later exit as the user shutting things down.
        if (running.status === "running") {
          void this.recordTerminal(
            running,
            cleanExit ? "succeeded" : "failed",
            { error: cleanExit ? null : (error ?? "Process exited") },
          );
        }
      },
      isCancelled: () => running.cancelled,
    };
  }

  private async appendLog(
    running: RunningJob,
    stream: InstallLogStream,
    data: string,
  ): Promise<void> {
    const timestamp = new Date();
    try {
      await appendInstallJobLog({
        jobId: running.jobId,
        stream,
        data,
        timestamp,
      });
    } catch {
      // Persisting a log shouldn't tank the install — surface to
      // subscribers but don't crash the strategy.
    }
    this.broadcast(running, {
      type: "log",
      stream,
      data,
      timestamp: timestamp.toISOString(),
    });
  }

  private async recordSpawn(
    running: RunningJob,
    childPid: string,
  ): Promise<void> {
    running.childPid = childPid;
    await updateInstallJob(running.jobId, { childPid });
    this.broadcast(running, {
      type: "status",
      status: running.status,
      childPid,
      error: running.error,
    });
  }

  private async recordTerminal(
    running: RunningJob,
    status: Exclude<InstallJobStatus, "pending" | "running">,
    patch: { error?: string | null },
  ): Promise<void> {
    if (
      running.status === "succeeded" ||
      running.status === "failed" ||
      running.status === "cancelled"
    ) {
      // Already terminal — ignore late events (e.g. process exit after
      // we've already declared cancel).
      return;
    }
    running.status = status;
    if (patch.error !== undefined) running.error = patch.error;
    await updateInstallJob(running.jobId, {
      status,
      error: running.error,
      finishedAt: new Date(),
    });
    this.broadcast(running, {
      type: "status",
      status,
      childPid: running.childPid,
      error: running.error,
    });
    // Drop subscribers shortly after — the SSE route closes itself
    // when it sees a terminal status, but we still want to free memory
    // if a client hangs around.
    this.jobs.delete(running.jobId);
  }

  private broadcast(running: RunningJob, event: InstallJobEvent): void {
    for (const sub of running.subscribers) {
      try {
        sub(event);
      } catch {
        // Subscriber threw — drop it rather than letting a single bad
        // listener block the others.
        running.subscribers.delete(sub);
      }
    }
  }
}

let singleton: LocalInstallManager | null = null;

export function getLocalInstallManager(): LocalInstallManager {
  if (!singleton) singleton = new LocalInstallManager();
  return singleton;
}

export type { LocalInstallManager };
