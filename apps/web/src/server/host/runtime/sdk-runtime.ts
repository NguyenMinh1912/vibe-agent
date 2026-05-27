import "server-only";

import type { CodingAgentRuntime } from "@vibe/host-protocol";

import {
  cancelSdkRunInProcess,
  getSdkContextUsageInProcess,
  inProcessStreamSdkRun,
  isSdkRunActiveInProcess,
  listSdkRunsInProcess,
  startSdkAgentRunInProcess,
} from "../in-process-sdk";

/**
 * The headless Claude Agent SDK runtime, expressed as a
 * `CodingAgentRuntime`. A thin adapter over the existing
 * `in-process-sdk` driver functions — no behavior change, it just gives
 * the registry a uniform object to dispatch to.
 */
export const sdkRuntime: CodingAgentRuntime = {
  id: "sdk",
  capabilities: { contextUsage: true, interactiveInput: false, resume: true },

  start: (spec) => startSdkAgentRunInProcess(spec),
  stream: (sessionId, signal) => inProcessStreamSdkRun(sessionId, signal),
  cancel: (sessionId) => cancelSdkRunInProcess(sessionId),
  isActive: (sessionId) => isSdkRunActiveInProcess(sessionId),
  listActive: () =>
    listSdkRunsInProcess().map((entry) => ({
      sessionId: entry.sessionId,
      processName: entry.processName,
      startedAt: new Date(entry.startedAt).toISOString(),
    })),
  getContextUsage: (sessionId) => getSdkContextUsageInProcess(sessionId),
};
