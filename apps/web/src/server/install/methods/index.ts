import "server-only";

import type { InstallMethod } from "@/lib/validations/install-job-schema";

import { startDockerInstall } from "./docker";
import { startProcessInstall } from "./process";
import { startServiceInstall } from "./service";
import type { InstallStrategy } from "./types";

const STRATEGIES: Record<InstallMethod, InstallStrategy> = {
  process: startProcessInstall,
  service: startServiceInstall,
  docker: startDockerInstall,
};

export function getInstallStrategy(method: InstallMethod): InstallStrategy {
  return STRATEGIES[method];
}

export type { InstallStrategy, InstallStrategyContext, InstallStrategyHandle } from "./types";
