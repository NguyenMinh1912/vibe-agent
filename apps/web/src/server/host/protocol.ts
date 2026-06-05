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
  ActiveAgentRun,
  AgentCleanupRequest,
  AgentContextUsageResponse,
  AgentEventStreamParams,
  AgentReattachRequest,
  AgentRunChunk,
  AgentRunRequest,
  AgentRunResponse,
  CicdStartRunRequest,
  CliTailStartRequest,
  HealthResponse,
  ListBranchesResponse,
  ListRunningSessionsResponse,
  ProcessStartRequest,
  SaveUploadRequest,
  SaveUploadResponse,
} from "@vibe/host-protocol";

import type { Step } from "@/lib/ci-cd/spec-schema";
import type {
  WorktreeFileContentDTO,
  WorktreeTreeDTO,
} from "@/lib/validations/editor-schema";
import type {
  BrowseFolderDTO,
  BrowseFolderQuery,
  CreateFolderDTO,
  CreateFolderInput,
  ProjectFileEntryDTO,
  SearchProjectFilesQuery,
} from "@/lib/validations/filesystem-schema";
import type {
  CreatePrInput,
  CreatePullRequestAccepted,
} from "@/lib/validations/issue-schema";
import type {
  ListProjectPullRequestsQuery,
  MergePullRequestInput,
  PullRequestDTO,
} from "@/lib/validations/pull-request-schema";
import type {
  AgentEventDTO,
  CreateSessionInput,
  SendAgentMessageInput,
  SessionDTO,
  SessionWithIssueDTO,
} from "@/lib/validations/session-schema";
import type { OpenEditorResult } from "@/server/editor";
import type { IssueCommit, IssueDiff } from "@/server/issues/diff";
import type { CommitResult, ScmFileDiff, ScmStatus } from "@/server/issues/scm";
import type {
  AgentEventListener,
  AgentHistoryPage,
} from "@/server/sessions/agent/agent.types";
import type { GlobalTerminalDTO } from "@/server/terminal/global-terminal";

export interface HostClient {
  // ---- Process primitives ---------------------------------------------
  // Exposed so high-level orchestration (session.service,
  // global-terminal, project-preview) can route process side-effects
  // through whichever HostClient is configured (in-process vs WS-RPC)
  // without caring which.
  processStart(input: ProcessStartRequest): Promise<void>;
  processHas(name: string): Promise<boolean>;
  processKill(name: string): Promise<void>;
  processWrite(name: string, data: string): Promise<void>;
  processResize(name: string, cols: number, rows: number): Promise<void>;

  /**
   * SSE-formatted ReadableStream of a process's output (`data:
   * <base64>\n\n` frames + 15s heartbeats). Same wire format the
   * existing session/global-terminal SSE routes return — they can swap
   * in this stream without changing their browser-facing protocol.
   */
  streamProcessOutput(
    name: string,
    outputPath: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;

  /**
   * Launch + register an agent run with the host runtime. The host
   * tracks the session so cancel + listActive + the `agent-events`
   * stream can resolve it by id, and the run-controller persists every
   * NDJSON line into host SQLite as the source of truth.
   */
  runAgent(spec: AgentRunRequest): Promise<AgentRunResponse>;

  /**
   * Idempotently register an already-running agent with the host
   * runtime. Used by the web reconciler post-restart so cancel still
   * works on sessions that were started by a prior process.
   */
  reattachAgentRun(input: AgentReattachRequest): Promise<void>;

  /** All runs currently tracked by the host runtime. */
  listActiveAgentRuns(): Promise<ActiveAgentRun[]>;

  /**
   * High-level event stream for an agent run. Yields parsed NDJSON
   * `event` chunks (with the host's eventId so persistence is
   * idempotent) and a final `run_status` chunk with the host's
   * authoritative status + claudeSessionId / lastAssistantText /
   * resultText already extracted.
   */
  streamAgentRun(
    params: AgentEventStreamParams,
    signal: AbortSignal,
  ): AsyncIterable<AgentRunChunk>;

  /**
   * Best-effort delete of the `/tmp/vibe-agent-<sessionId>.*` files an
   * agent run produced. Called from `finalize()` after the runner has
   * read stderr / extracted result text from the exit chunk.
   */
  cleanupAgent(input: AgentCleanupRequest): Promise<void>;

  /**
   * Start tailing an interactive `cli`-runtime session's claude
   * transcript on the host that owns its PTY (VIBE-246). The host maps
   * each assistant/user line into the agent-events store + outbox so the
   * web reconstructs the timeline and finalises the turn (issue comment,
   * auto-commit) the same way the SDK runtime does. The in-process impl
   * runs the equivalent web-local watcher instead.
   */
  startCliTranscriptTail(input: CliTailStartRequest): Promise<void>;
  /** Stop a tailer started by {@link startCliTranscriptTail}. No-op if none. */
  stopCliTranscriptTail(sessionId: string): Promise<void>;

  // ---- Lifecycle -------------------------------------------------------
  /**
   * Functional health check. With the in-process impl this is local; with
   * the HTTP impl it round-trips to the host service, so a successful call
   * proves the boundary is wired.
   */
  health(): Promise<HealthResponse>;

  /**
   * Active sessions known to the host runtime. Empty until the agent
   * runtime moves into the host service in Phase 5.
   */
  listRunningSessions(): Promise<ListRunningSessionsResponse>;

  // ---- Filesystem ------------------------------------------------------
  browseFolder(input: BrowseFolderQuery): Promise<BrowseFolderDTO>;
  createFolder(input: CreateFolderInput): Promise<CreateFolderDTO>;
  searchProjectFiles(
    projectId: string,
    query: SearchProjectFilesQuery,
  ): Promise<ProjectFileEntryDTO[]>;

  // ---- Uploads ---------------------------------------------------------
  // Writes a user-uploaded file (comment image) onto this host's
  // filesystem so a forwarded prompt can reference it by absolute path
  // for the interactive `claude` CLI to read (VIBE-368).
  saveUpload(input: SaveUploadRequest): Promise<SaveUploadResponse>;

  // ---- Worktrees -------------------------------------------------------
  ensureIssueWorktree(input: {
    repoPath: string;
    issueKey: string;
    baseBranch?: string;
  }): Promise<string>;

  /** List a repo's branches for the worktree base-branch picker. */
  listRepoBranches(input: { repoPath: string }): Promise<ListBranchesResponse>;

  // ---- Worktree file editor -------------------------------------------
  listWorktreeTree(input: {
    worktreePath: string;
    relPath: string;
  }): Promise<WorktreeTreeDTO>;
  /**
   * Doc-only variant of {@link listWorktreeTree}: keeps documentation files
   * and only the directories that contain docs (recursively). Used by the
   * Local docs browser so empty folders are hidden.
   */
  listWorktreeDocsTree(input: {
    worktreePath: string;
    relPath: string;
    docExtensions: readonly string[];
  }): Promise<WorktreeTreeDTO>;
  readWorktreeFile(input: {
    worktreePath: string;
    relPath: string;
  }): Promise<WorktreeFileContentDTO>;
  writeWorktreeFile(input: {
    worktreePath: string;
    relPath: string;
    content: string;
  }): Promise<WorktreeFileContentDTO>;

  // ---- Sessions --------------------------------------------------------
  listAllSessions(): Promise<SessionWithIssueDTO[]>;
  listSessionsByIssue(issueId: string): Promise<SessionDTO[]>;
  startSession(
    input: CreateSessionInput & {
      promptTemplateOverride?: string;
      userMessage?: string;
    },
  ): Promise<SessionDTO>;
  startOrRestartPreviewSession(issueId: string): Promise<SessionDTO>;
  stopPreviewSession(issueId: string): Promise<SessionDTO | null>;
  findActivePreviewSession(issueId: string): Promise<SessionDTO | null>;
  stopSession(id: string): Promise<SessionDTO>;
  sendInput(id: string, data: string): Promise<void>;
  resizeSession(id: string, cols: number, rows: number): Promise<void>;
  streamSessionOutput(
    id: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;

  // ---- Agent runtime ---------------------------------------------------
  cancelAgentRun(sessionId: string): Promise<void>;
  /**
   * Live `/context` breakdown from the SDK for a running session.
   * Returns `{ status: "stopped" }` when no run is active so callers
   * can fall back to the event-derived summary.
   */
  getAgentContextUsage(sessionId: string): Promise<AgentContextUsageResponse>;
  getAgentHistory(sessionId: string): Promise<AgentEventDTO[]>;
  getAgentHistoryPage(
    sessionId: string,
    limit: number,
    beforeSeq?: number,
  ): Promise<AgentHistoryPage>;
  isAgentRunning(sessionId: string): boolean;
  subscribeAgent(sessionId: string, listener: AgentEventListener): () => void;
  sendAgentMessage(
    sessionId: string,
    input: SendAgentMessageInput,
  ): Promise<void>;
  resumeAgentInTerminal(sessionId: string): Promise<void>;

  // ---- Global terminals ------------------------------------------------
  createGlobalTerminal(
    userId: string,
    input?: { title?: string; cwd?: string },
  ): Promise<GlobalTerminalDTO>;
  listGlobalTerminals(userId: string): Promise<GlobalTerminalDTO[]>;
  renameGlobalTerminal(
    id: string,
    userId: string,
    title: string,
  ): Promise<GlobalTerminalDTO>;
  deleteGlobalTerminal(id: string, userId: string): Promise<void>;
  sendGlobalTerminalInput(
    id: string,
    userId: string,
    data: string,
  ): Promise<void>;
  resizeGlobalTerminal(
    id: string,
    userId: string,
    cols: number,
    rows: number,
  ): Promise<void>;
  streamGlobalTerminalOutput(
    id: string,
    userId: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;

  // ---- Issues / git ----------------------------------------------------
  getIssueDiff(issueId: string, commits?: string[]): Promise<IssueDiff>;
  getIssueCommits(issueId: string): Promise<IssueCommit[]>;
  cleanupIssueResources(issueId: string): Promise<{ removedSessions: number }>;
  createPullRequest(
    issueId: string,
    input: CreatePrInput,
  ): Promise<CreatePullRequestAccepted>;
  getIssuePullRequest(issueId: string): Promise<PullRequestDTO | null>;
  listProjectPullRequests(
    projectId: string,
    query: ListProjectPullRequestsQuery,
  ): Promise<{ items: PullRequestDTO[]; total: number }>;
  mergePullRequest(
    projectId: string,
    prNumber: number,
    input: MergePullRequestInput,
  ): Promise<void>;

  // ---- SCM (in-editor source control) ---------------------------------
  getScmStatus(issueId: string): Promise<ScmStatus>;
  scmStageFiles(issueId: string, paths: string[]): Promise<void>;
  scmUnstageFiles(issueId: string, paths: string[]): Promise<void>;
  scmDiscardChanges(issueId: string, paths: string[]): Promise<void>;
  scmCommit(issueId: string, message: string): Promise<CommitResult>;
  getScmFileDiff(
    issueId: string,
    path: string,
    source: "staged" | "unstaged",
  ): Promise<ScmFileDiff>;

  // ---- Editor ----------------------------------------------------------
  openInVSCode(
    path: string,
    options?: { sshHost?: string | null },
  ): Promise<OpenEditorResult>;

  // ---- CI/CD -----------------------------------------------------------
  // Workflow runs are sequential per the v1 spec. Each step gets its own
  // tmux session + on-disk log file (mirroring the agent pattern) so the
  // UI can stream and pass/fail one step at a time. Inline types stay
  // here until the HTTP boundary is wired; at that point they move to
  // `@vibe/host-protocol/schemas/ci-cd.ts`.
  ensureCiCdWorktree(input: {
    runId: string;
    repoPath: string;
    baseBranch: string;
  }): Promise<{ worktreePath: string; runBranch: string }>;

  startCiCdStep(input: {
    runId: string;
    stepRunId: string;
    worktreePath: string;
    step: Step;
    // Pre-decrypted credential, only set when `step.type === "ssh"`. The
    // host writes the secret to a 0600 tempfile under
    // /tmp/vibe-ci-keys/<runId>/<stepRunId> and removes it on step finalize.
    resolvedCredential?: {
      host: string;
      port: number;
      user: string;
      authType: "key" | "password";
      secret: string;
    };
  }): Promise<{ processName: string; logPath: string }>;

  streamCiCdStep(
    stepRunId: string,
    logPath: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;

  waitCiCdStep(input: {
    stepRunId: string;
    processName: string;
    logPath: string;
  }): Promise<{ exitCode: number; logOffset: number }>;

  finalizeCiCdRun(input: {
    runId: string;
    worktreePath: string;
    workflowName: string;
    // When all attempted steps succeeded. The auto-commit only happens on
    // success per §12 Q2 (commit only when run finished successfully).
    allStepsSucceeded: boolean;
  }): Promise<{ filesChanged: number; commitSha: string | null }>;

  removeCiCdWorktree(input: {
    runId: string;
    repoPath: string;
    worktreePath: string;
  }): Promise<void>;

  // ---- CI/CD host runtime (VIBE-145) ----------------------------------
  // Single RPC that hands the host the ordered, fully-resolved step
  // list. The host owns the orchestrator state machine from there;
  // lifecycle updates land on web via the outbox-ingest endpoint.
  //
  // Idempotent on `runId`: a second call with the same id (e.g. WS
  // reconnect-mid-RPC retry) is a no-op. Steps with `kind: "ssh"`
  // carry the decrypted credential — web is the only side with the
  // encryption key (see plan §9 Q2).
  cicdStartRun(input: CicdStartRunRequest): Promise<{ accepted: true }>;

  /** Optimistic cancel — host marks intent, controller stops at the next boundary. */
  cicdCancelRun(runId: string): Promise<{ accepted: true }>;

  /** Tear down host SQLite + worktree + credential tempfiles for a finished run. */
  cicdRemoveWorktreeAndState(input: {
    runId: string;
    repoPath: string;
    worktreePath: string;
  }): Promise<{ ok: true }>;
}
