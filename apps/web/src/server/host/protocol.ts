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
  AgentEventStreamParams,
  AgentLaunchRequest,
  AgentLaunchResponse,
  AgentOutputChunk,
  AgentOutputParams,
  AgentReattachRequest,
  AgentRunChunk,
  AgentRunRequest,
  AgentRunResponse,
  HealthResponse,
  ListRunningSessionsResponse,
  TmuxBootstrapRequest,
} from "@vibe/host-protocol";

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
import type { CreatePrInput } from "@/lib/validations/issue-schema";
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
import type { IssueDiff } from "@/server/issues/diff";
import type { CreatePullRequestResult } from "@/server/issues/pr";
import type {
  CommitResult,
  ScmFileDiff,
  ScmStatus,
} from "@/server/issues/scm";
import type {
  AgentEventListener,
  AgentHistoryPage,
} from "@/server/sessions/agent/agent.types";
import type { GlobalTerminalDTO } from "@/server/terminal/global-terminal";

export interface HostClient {
  // ---- Tmux primitives -------------------------------------------------
  // Exposed so high-level orchestration in modules like session.service
  // and global-terminal can route tmux side-effects through whichever
  // HostClient is configured (in-process vs HTTP) without caring which.
  tmuxBootstrap(input: TmuxBootstrapRequest): Promise<void>;
  tmuxHasSession(name: string): Promise<boolean>;
  tmuxKillSession(name: string): Promise<void>;
  tmuxSendKeysLiteral(name: string, data: string): Promise<void>;

  /**
   * SSE-formatted ReadableStream of a tmux pane's output (`data:
   * <base64>\n\n` frames + 15s heartbeats). Same wire format the existing
   * session/global-terminal SSE routes return — they can swap in this
   * stream without changing their browser-facing protocol.
   */
  streamTmuxOutput(
    name: string,
    outputPath: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;

  /**
   * Low-level launch — spawns `claude` in a dedicated tmux session and
   * returns paths. Used today; phased out in favour of `runAgent` once
   * everything subscribes via `streamAgentRun`.
   */
  launchAgent(spec: AgentLaunchRequest): Promise<AgentLaunchResponse>;

  /**
   * Launch + register the run with the host's runtime. Same response
   * shape as launchAgent, but the host now tracks the session so cancel
   * + listActive + the `agent-events` stream can resolve it by id.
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
   * Async iterator over the parsed NDJSON events from a running agent
   * plus a single `exit` chunk on completion. Aborts the underlying
   * tail + exit-poll when `signal` is aborted.
   *
   * Use `streamAgentRun` for new code — this stream is paths-keyed and
   * does not let the host's runtime track subscribers.
   */
  streamAgentOutput(
    params: AgentOutputParams,
    signal: AbortSignal,
  ): AsyncIterable<AgentOutputChunk>;

  /**
   * High-level event stream for an agent run. Yields parsed NDJSON
   * `event` chunks and a final `run_status` chunk with status (host's
   * authoritative cancel/succeed/fail classification) plus
   * claudeSessionId / lastAssistantText / resultText already extracted.
   *
   * The host runtime owns the registry side-effects (deregister on
   * exit), so unlike `streamAgentOutput` the caller does not need to
   * manage the lifecycle separately.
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

  // ---- Worktrees -------------------------------------------------------
  ensureIssueWorktree(input: {
    repoPath: string;
    issueKey: string;
  }): Promise<string>;

  // ---- Worktree file editor -------------------------------------------
  listWorktreeTree(input: {
    worktreePath: string;
    relPath: string;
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
    input: CreateSessionInput & { promptTemplateOverride?: string },
  ): Promise<SessionDTO>;
  startOrRestartPreviewSession(issueId: string): Promise<SessionDTO>;
  stopPreviewSession(issueId: string): Promise<SessionDTO | null>;
  findActivePreviewSession(issueId: string): Promise<SessionDTO | null>;
  stopSession(id: string): Promise<SessionDTO>;
  sendInput(id: string, data: string): Promise<void>;
  streamSessionOutput(
    id: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;

  // ---- Agent runtime ---------------------------------------------------
  cancelAgentRun(sessionId: string): Promise<void>;
  getAgentHistory(sessionId: string): Promise<AgentEventDTO[]>;
  getAgentHistoryPage(
    sessionId: string,
    limit: number,
    beforeSeq?: number,
  ): Promise<AgentHistoryPage>;
  isAgentRunning(sessionId: string): boolean;
  subscribeAgent(
    sessionId: string,
    listener: AgentEventListener,
  ): () => void;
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
  streamGlobalTerminalOutput(
    id: string,
    userId: string,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;

  // ---- Issues / git ----------------------------------------------------
  getIssueDiff(issueId: string): Promise<IssueDiff>;
  cleanupIssueResources(
    issueId: string,
  ): Promise<{ removedSessions: number }>;
  createPullRequest(
    issueId: string,
    input: CreatePrInput,
  ): Promise<CreatePullRequestResult>;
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
}
