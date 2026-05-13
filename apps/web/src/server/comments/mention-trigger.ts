import "server-only";

import { parseMentions } from "@/lib/comments/mentions";
import { buildAgentPrompt } from "@/lib/sessions/agent-prompt";
import type { CommentDTO } from "@/lib/validations/comment-schema";
import type { Agent } from "@/lib/db/schema/agents";
import { findAgentsByNames } from "@/server/agents/agent.repository";
import { findTemplateByAgentAndName } from "@/server/agents/agent-template.repository";
import { findIssueById } from "@/server/issues/issue.repository";
import { findProjectById } from "@/server/projects/project.repository";
import { isAgentRunning, sendAgentMessage, startSession } from "@/server/sessions";
import { findLatestAgentSessionByAgent } from "@/server/sessions/session.repository";

import {
  createAgentIssueComment,
  listIssueComments,
  postAgentProcessingAck,
} from "./comment.service";

function buildConversationHistory(comments: CommentDTO[]): string {
  if (comments.length === 0) return "";
  const lines = comments.map((c) => {
    const name =
      c.author.type === "agent"
        ? `Agent:${c.author.name}`
        : (c.author.name ?? "User");
    const ts = c.createdAt.slice(0, 16).replace("T", " ");
    return `[${name}] ${ts}: ${c.content}`;
  });
  return `<conversation_history>\n${lines.join("\n")}\n</conversation_history>\n\n`;
}

const RUNNING_NOTICE = (name: string) =>
  `@${name} is currently running — wait for it to finish before mentioning it again.`;

const NEEDS_MESSAGE_NOTICE = (name: string) =>
  `Please provide a message for @${name} after the mention.`;

const NOT_FOUND_NOTICE = (handle: string) =>
  `No agent named "${handle}" was found.`;

// Pluggable callbacks so the same dispatch logic can drive both issue
// comments and project chat conversations. The comment trigger writes
// notices/acks as agent comments; the chat trigger writes them as
// assistant chat messages.
export type MentionDispatchHandlers = {
  postNotice: (
    body: string,
    link?: { agentId?: string; sessionId?: string },
  ) => Promise<void>;
  postAck: (agentId: string | null, sessionId: string) => Promise<void>;
  // Sessions already handled upstream (e.g. parent-reply forwarding) — we
  // skip mentions that resolve to the same session so we don't double-send.
  skipSessionIds?: Set<string>;
};

export async function dispatchAgentMentions(
  issueId: string,
  content: string,
  handlers: MentionDispatchHandlers,
): Promise<void> {
  const { handles } = parseMentions(content);
  if (handles.length === 0) return;

  const matched = await findAgentsByNames(handles);
  const byName = new Map<string, Agent>();
  for (const a of matched) byName.set(a.name.toLowerCase(), a);

  const skipSessions = handlers.skipSessionIds ?? new Set<string>();

  for (const handle of handles) {
    const agent = byName.get(handle);
    if (!agent) {
      await handlers.postNotice(NOT_FOUND_NOTICE(handle));
      continue;
    }

    try {
      await dispatchToAgent({
        issueId,
        content,
        agent,
        skipSessions,
        handlers,
      });
    } catch (err) {
      // Don't fail the upstream call if a single mention dispatch fails.
      console.error(
        `Failed to dispatch @${agent.name} mention on issue ${issueId}`,
        err,
      );
    }
  }
}

export type MentionTriggerOptions = {
  skipSessionIds?: Set<string>;
};

export async function triggerCommentMentions(
  issueId: string,
  parentCommentId: string,
  content: string,
  opts: MentionTriggerOptions = {},
): Promise<void> {
  await dispatchAgentMentions(issueId, content, {
    postNotice: async (body, link) => {
      try {
        await createAgentIssueComment(
          issueId,
          link?.agentId ?? null,
          link?.sessionId ?? null,
          body,
          parentCommentId,
        );
      } catch (err) {
        console.error("Failed to post mention-trigger notice", err);
      }
    },
    postAck: async (agentId, sessionId) => {
      await postAgentProcessingAck(
        issueId,
        parentCommentId,
        agentId,
        sessionId,
      );
    },
    skipSessionIds: opts.skipSessionIds,
  });
}

// Extract the first word of message and check if it matches a named template.
// Returns the template row and remaining message if matched, or null.
async function resolveTemplateKeyword(
  agentId: string,
  message: string,
): Promise<{ template: { name: string; promptTemplate: string }; rest: string } | null> {
  if (!message) return null;
  const spaceIdx = message.indexOf(" ");
  const keyword = spaceIdx === -1 ? message : message.slice(0, spaceIdx);
  if (!/^[a-z0-9_-]+$/.test(keyword)) return null;

  const template = await findTemplateByAgentAndName(agentId, keyword);
  if (!template) return null;

  const rest = spaceIdx === -1 ? "" : message.slice(spaceIdx + 1).trim();
  return { template, rest };
}

async function dispatchToAgent(args: {
  issueId: string;
  content: string;
  agent: Agent;
  skipSessions: Set<string>;
  handlers: MentionDispatchHandlers;
}): Promise<void> {
  const { issueId, content, agent, skipSessions, handlers } = args;

  const { contentWithoutMentions } = parseMentions(content);

  // Fetch conversation history so the agent has full context of what was discussed.
  let history = "";
  try {
    const comments = await listIssueComments(issueId);
    history = buildConversationHistory(comments);
  } catch {
    // Non-fatal: proceed without history if fetch fails.
  }

  // Check if the message starts with a named template keyword.
  const templateMatch = await resolveTemplateKeyword(
    agent.id,
    contentWithoutMentions,
  );

  const existing = await findLatestAgentSessionByAgent(issueId, agent.id);

  if (!existing) {
    // No session yet — start a new one.
    if (templateMatch) {
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        promptTemplateOverride: history + templateMatch.template.promptTemplate,
      });
      await handlers.postAck(agent.id, started.id);
    } else if (contentWithoutMentions) {
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        promptTemplateOverride: history + contentWithoutMentions,
      });
      await handlers.postAck(agent.id, started.id);
    } else {
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        promptTemplateOverride: history + agent.promptTemplate,
      });
      await handlers.postAck(agent.id, started.id);
    }
    return;
  }

  if (skipSessions.has(existing.id)) return;

  if (existing.agentRunStatus === "running" || isAgentRunning(existing.id)) {
    await handlers.postNotice(RUNNING_NOTICE(agent.name), {
      agentId: agent.id,
      sessionId: existing.id,
    });
    return;
  }

  if (templateMatch) {
    const issue = await findIssueById(issueId);
    const project = issue?.projectId
      ? await findProjectById(issue.projectId)
      : null;
    const rendered = buildAgentPrompt(templateMatch.template.promptTemplate, {
      issue_id: issue?.id ?? "",
      issue_key: issue?.key ?? "",
      title: issue?.title ?? "",
      description: issue?.description ?? "",
      user_message: templateMatch.rest,
      project_id: project?.id ?? "",
      project_name: project?.name ?? "",
      agent_id: agent.id,
      agent_name: agent.name,
      agent_model: agent.model,
      agent_execution_mode: agent.executionMode,
    });
    await sendAgentMessage(existing.id, { prompt: history + rendered });
    await handlers.postAck(agent.id, existing.id);
    return;
  }

  if (!contentWithoutMentions) {
    await handlers.postNotice(NEEDS_MESSAGE_NOTICE(agent.name), {
      agentId: agent.id,
      sessionId: existing.id,
    });
    return;
  }

  await sendAgentMessage(existing.id, { prompt: history + contentWithoutMentions });
  await handlers.postAck(agent.id, existing.id);
}
