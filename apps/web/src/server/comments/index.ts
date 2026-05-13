export {
  createAgentIssueComment,
  createIssueComment,
  deleteComment,
  getCommentById,
  listIssueComments,
  postAgentProcessingAck,
  updateComment,
} from "./comment.service";
export {
  type CommentEvent,
  subscribeIssueComments,
} from "./comment.events";
export {
  dispatchAgentMentions,
  triggerCommentMentions,
  type MentionDispatchHandlers,
  type MentionDispatchOptions,
} from "./mention-trigger";
