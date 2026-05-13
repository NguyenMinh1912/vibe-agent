/**
 * Backwards-compat barrel. The original 537-LOC `repository.ts` was
 * split during the VIBE-157 refactor into three focused files:
 *
 *  - `./run-state.repo`        — plain CRUD on cicd_run_state /
 *                                 cicd_step_state, cancel flag, reads,
 *                                 deletion, row mappers
 *  - `./lifecycle-events.repo` — emit{Run,Step}{Started,Finished}
 *                                 wrappers + the shared `appendEvent`
 *                                 transaction
 *  - `./outbox.repo`           — listDue / delete / defer / count
 *                                 helpers for the relay
 *
 * Existing callers do `import * as repo from "./repository"`, so
 * re-exporting from one barrel keeps every call site working with no
 * import changes.
 */

export {
  deleteRunState,
  getRunState,
  getStepStates,
  insertRunState,
  insertStepState,
  isCancelRequested,
  listAllRunIds,
  loadActiveRuns,
  requestCancel,
  type CicdRunStateRow,
  type CicdStepStateRow,
  type InsertRunStateInput,
  type InsertStepStateInput,
} from "./run-state.repo";

export {
  emitRunFinished,
  emitRunStarted,
  emitStepFinished,
  emitStepStarted,
} from "./lifecycle-events.repo";

export {
  countCicdOutbox,
  deferCicdOutbox,
  deleteCicdOutbox,
  listDueCicdOutbox,
  type CicdOutboxEntry,
} from "./outbox.repo";
