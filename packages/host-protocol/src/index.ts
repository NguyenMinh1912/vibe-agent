/**
 * Wire-protocol contract between the web app and the host service.
 *
 * Both sides import from this package — the web app uses the schemas to
 * validate responses, and the host service uses them to validate inbound
 * requests. As more methods cross the boundary, schemas land here first
 * and only then get wired up on either side.
 */
export { PROTOCOL_VERSION } from "./version";
export {
  HealthResponseSchema,
  type HealthResponse,
} from "./schemas/health";
export {
  ListRunningSessionsResponseSchema,
  RunningSessionEntrySchema,
  type ListRunningSessionsResponse,
  type RunningSessionEntry,
} from "./schemas/sessions";
export {
  BrowseFolderRequestSchema,
  BrowseFolderResponseSchema,
  CreateFolderRequestSchema,
  CreateFolderResponseSchema,
  FolderEntrySchema,
  ProjectFileEntrySchema,
  SearchProjectFilesRequestSchema,
  SearchProjectFilesResponseSchema,
  type BrowseFolderRequest,
  type BrowseFolderResponse,
  type CreateFolderRequest,
  type CreateFolderResponse,
  type FolderEntry,
  type ProjectFileEntry,
  type SearchProjectFilesRequest,
  type SearchProjectFilesResponse,
} from "./schemas/filesystem";
export {
  OpenEditorRequestSchema,
  OpenEditorResponseSchema,
  type OpenEditorRequest,
  type OpenEditorResponse,
} from "./schemas/editor";
export {
  EnsureIssueWorktreeRequestSchema,
  EnsureIssueWorktreeResponseSchema,
  RemoveIssueWorktreeRequestSchema,
  RemoveIssueWorktreeResponseSchema,
  type EnsureIssueWorktreeRequest,
  type EnsureIssueWorktreeResponse,
  type RemoveIssueWorktreeRequest,
  type RemoveIssueWorktreeResponse,
} from "./schemas/worktree";
export {
  DiffFileSchema,
  DiffFileStatusSchema,
  GetDiffRequestSchema,
  GetDiffResponseSchema,
  type DiffFile,
  type DiffFileStatus,
  type GetDiffRequest,
  type GetDiffResponse,
} from "./schemas/diff";
export {
  CreatePullRequestRequestSchema,
  CreatePullRequestResponseSchema,
  type CreatePullRequestRequest,
  type CreatePullRequestResponse,
} from "./schemas/pr";
export {
  ChunkMessageSchema,
  ClientMessageSchema,
  EndMessageSchema,
  ServerMessageSchema,
  STREAM_KINDS,
  StreamErrorMessageSchema,
  StreamKindSchema,
  SubscribeMessageSchema,
  UnsubscribeMessageSchema,
  type ChunkMessage,
  type ClientMessage,
  type EndMessage,
  type ServerMessage,
  type StreamErrorMessage,
  type StreamKind,
  type SubscribeMessage,
  type UnsubscribeMessage,
} from "./schemas/stream";
export {
  TmuxBootstrapRequestSchema,
  TmuxHasSessionRequestSchema,
  TmuxHasSessionResponseSchema,
  TmuxKillSessionRequestSchema,
  TmuxSendKeysRequestSchema,
  type TmuxBootstrapRequest,
  type TmuxHasSessionRequest,
  type TmuxHasSessionResponse,
  type TmuxKillSessionRequest,
  type TmuxSendKeysRequest,
} from "./schemas/tmux";
export {
  TerminalOutputChunkSchema,
  TerminalOutputParamsSchema,
  type TerminalOutputChunk,
  type TerminalOutputParams,
} from "./schemas/terminal";
export {
  AgentLaunchRequestSchema,
  AgentLaunchResponseSchema,
  AgentModeSchema,
  AgentModelSchema,
  type AgentLaunchRequest,
  type AgentLaunchResponse,
  type AgentMode,
  type AgentModel,
} from "./schemas/agent";
export {
  AgentCleanupRequestSchema,
  type AgentCleanupRequest,
} from "./schemas/agent-cleanup";
export {
  AGENT_CLOSE_GOING_AWAY,
  AGENT_CLOSE_SUPERSEDED,
  AGENT_CLOSE_TIMEOUT,
  AGENT_CLOSE_TOKEN_REVOKED,
  AgentHelloFrameSchema,
  AgentLinkClientFrameSchema,
  AgentLinkServerFrameSchema,
  AgentRpcCallFrameSchema,
  AgentRpcResultFrameSchema,
  AgentStreamChunkFrameSchema,
  AgentStreamCloseFrameSchema,
  AgentStreamEndFrameSchema,
  AgentStreamErrorFrameSchema,
  AgentStreamOpenFrameSchema,
  type AgentHelloFrame,
  type AgentLinkClientFrame,
  type AgentLinkServerFrame,
  type AgentRpcCallFrame,
  type AgentRpcResultFrame,
  type AgentStreamChunkFrame,
  type AgentStreamCloseFrame,
  type AgentStreamEndFrame,
  type AgentStreamErrorFrame,
  type AgentStreamOpenFrame,
} from "./schemas/agent-link";
export {
  ActiveAgentRunSchema,
  AgentCancelRequestSchema,
  AgentEventIngestEntrySchema,
  AgentEventIngestRequestSchema,
  AgentEventIngestResponseSchema,
  AgentEventStreamParamsSchema,
  AgentReattachRequestSchema,
  AgentRunChunkSchema,
  AgentRunEventChunkSchema,
  AgentRunRequestSchema,
  AgentRunResponseSchema,
  AgentRunStatusChunkSchema,
  ListActiveAgentRunsResponseSchema,
  type ActiveAgentRun,
  type AgentCancelRequest,
  type AgentEventIngestEntry,
  type AgentEventIngestRequest,
  type AgentEventIngestResponse,
  type AgentEventStreamParams,
  type AgentReattachRequest,
  type AgentRunChunk,
  type AgentRunEventChunk,
  type AgentRunRequest,
  type AgentRunResponse,
  type AgentRunStatusChunk,
  type ListActiveAgentRunsResponse,
} from "./schemas/agent-runtime";
