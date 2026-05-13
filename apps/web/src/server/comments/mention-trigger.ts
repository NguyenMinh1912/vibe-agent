import "server-only";

import { parseMentions } from "@/lib/comments/mentions";
import { buildAgentPrompt } from "@/lib/sessions/agent-prompt";
import type { Agent } from "@/lib/db/schema/agents";
import { findAgentsByNames } from "@/server/agents/agent.repository";
import { findTemplateByAgentAndName } from "@/server/agents/agent-template.repository";
import { findIssueById } from "@/server/issues/issue.repository";
import { findProjectById } from "@/server/projects/project.repository";
import { isAgentRunning, sendAgentMessage, startSession } from "@/server/sessions";
import { findLatestAgentSessionByAgent } from "@/server/sessions/session.repository";

import { findCommentWithAuthorById } from "./comment.repository";
import {
  createAgentIssueComment,
  postAgentProcessingAck,
} from "./comment.service";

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

export type MentionDispatchOptions = {
  // When the mention came from a reply, the parent comment is fetched and
  // its body is injected into the dispatched prompt so the mentioned agent
  // can keep context across actor boundaries.
  parentCommentId?: string | null;
};

export async function dispatchAgentMentions(
  issueId: string,
  content: string,
  handlers: MentionDispatchHandlers,
  options: MentionDispatchOptions = {},
): Promise<void> {
  const { handles } = parseMentions(content);
  if (handles.length === 0) return;

  const matched = await findAgentsByNames(handles);
  const byName = new Map<string, Agent>();
  for (const a of matched) byName.set(a.name.toLowerCase(), a);

  const skipSessions = handlers.skipSessionIds ?? new Set<string>();

  // Build the reply-context prefix once per dispatch — the parent comment
  // is the same for every mention in the same reply.
  const replyContext = await buildReplyContextPrefix(options.parentCommentId);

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
        replyContext,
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
  await dispatchAgentMentions(
    issueId,
    content,
    {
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
    },
    { parentCommentId },
  );
}

// Fetch the parent comment and format it as a quoted-block prefix so the
// mentioned agent — which has no shared history with the parent's author —
// can ground its response. Returns "" when there's no parent or it has no
// usable content.
async function buildReplyContextPrefix(
  parentCommentId: string | null | undefined,
): Promise<string> {
  if (!parentCommentId) return "";
  const parent = await findCommentWithAuthorById(parentCommentId);
  if (!parent) return "";
  const body = parent.content?.trim();
  if (!body) return "";
  const authorLabel =
    parent.actorType === "agent"
      ? `@${parent.agent?.name ?? "agent"}`
      : (parent.user?.name ?? "the user");
  const quoted = body.replace(/\r?\n/g, "\n> ");
  return `[Replying to a previous comment by ${authorLabel}]\n> ${quoted}\n\n`;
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
  replyContext: string;
  skipSessions: Set<string>;
  handlers: MentionDispatchHandlers;
}): Promise<void> {
  const { issueId, content, agent, replyContext, skipSessions, handlers } = args;

  const { contentWithoutMentions } = parseMentions(content);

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
        promptTemplateOverride: replyContext + templateMatch.template.promptTemplate,
      });
      await handlers.postAck(agent.id, started.id);
    } else if (contentWithoutMentions) {
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        promptTemplateOverride: replyContext + contentWithoutMentions,
      });
      await handlers.postAck(agent.id, started.id);
    } else if (replyContext) {
      // Bare @mention reply with no body — the parent comment IS the
      // message. Layer it on top of the agent's stock prompt template so
      // the standard issue context still resolves.
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        promptTemplateOverride: replyContext + agent.promptTemplate,
      });
      await handlers.postAck(agent.id, started.id);
    } else {
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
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
    const prompt = buildAgentPrompt(templateMatch.template.promptTemplate, {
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
    await sendAgentMessage(existing.id, { prompt: replyContext + prompt });
    await handlers.postAck(agent.id, existing.id);
    return;
  }

  if (!contentWithoutMentions) {
    if (replyContext) {
      // Bare @mention reply on a returning session — forward the parent
      // comment as the new turn so the agent has something to act on.
      await sendAgentMessage(existing.id, { prompt: replyContext.trimEnd() });
      await handlers.postAck(agent.id, existing.id);
      return;
    }
    await handlers.postNotice(NEEDS_MESSAGE_NOTICE(agent.name), {
      agentId: agent.id,
      sessionId: existing.id,
    });
    return;
  }

  await sendAgentMessage(existing.id, {
    prompt: replyContext + contentWithoutMentions,
  });
  await handlers.postAck(agent.id, existing.id);
}
