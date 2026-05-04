import "server-only";

import { browseFolder, searchProjectFiles } from "@/server/filesystem";

import type { HostClient } from "./protocol";

/**
 * In-process implementation of {@link HostClient}. Calls the existing
 * server modules directly. Used until the host service is split out into
 * its own process.
 */
export const inProcessHostClient: HostClient = {
  browseFolder,
  searchProjectFiles,
};
