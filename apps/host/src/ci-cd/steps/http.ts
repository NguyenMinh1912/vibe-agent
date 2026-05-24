import { processHost } from "../../process";

import {
  createDefaultHttpClient,
  type HttpClientAdapter,
} from "../adapters/http";
import { createCicdLogger } from "../log";
import { ciCdLogPath, ciCdProcessName } from "../paths";

import { createHttpRunner } from "./http-runner";
import type { StepStrategy } from "./types";

const log = createCicdLogger("ci-cd-step-http");

/**
 * `http` step — issues an outbound HTTP request from the host. Runs in
 * ProcessHost's in-process backend so the unified wait/kill plumbing
 * applies. The HTTP client is injected via `HttpClientAdapter` so
 * tests can stub network calls.
 */

let injectedClient: HttpClientAdapter | null = null;

/** Test seam — override the HTTP client for the lifetime of the test. */
export function __setHttpClientForTests(client: HttpClientAdapter | null): void {
  injectedClient = client;
}

export const httpStepStrategy: StepStrategy<"http"> = {
  kind: "http",
  async start({ runId, stepRunId, worktreePath, step }) {
    const name = ciCdProcessName(runId, stepRunId);
    const logPath = ciCdLogPath(stepRunId);
    log.info("start", {
      runId,
      stepRunId,
      stepName: step.name,
      method: step.method,
      url: step.url,
      timeoutSeconds: step.timeoutSeconds,
      name,
      log: logPath,
    });
    const client = injectedClient ?? createDefaultHttpClient();
    await processHost.start({
      name,
      cwd: worktreePath,
      logPath,
      mode: "in-process",
      runner: createHttpRunner({ step, client }),
    });
    return { processName: name, logPath };
  },
};
