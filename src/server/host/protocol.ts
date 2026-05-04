/**
 * Host service boundary contract.
 *
 * Every method here will eventually be served by a separate `host-service`
 * process (see `docs/HOST_SERVICE_MIGRATION_PLAN.md`). For now the only
 * implementation is in-process — but routes should depend on this contract,
 * not on the underlying `src/server/...` modules, so the boundary can move
 * later without touching the API surface.
 */

import type {
  BrowseFolderDTO,
  BrowseFolderQuery,
  ProjectFileEntryDTO,
  SearchProjectFilesQuery,
} from "@/lib/validations/filesystem-schema";

export interface HostClient {
  /** List subdirectories of an absolute path on the host filesystem. */
  browseFolder(input: BrowseFolderQuery): Promise<BrowseFolderDTO>;

  /** Search a project's tracked files by basename/path substring. */
  searchProjectFiles(
    projectId: string,
    query: SearchProjectFilesQuery,
  ): Promise<ProjectFileEntryDTO[]>;
}
