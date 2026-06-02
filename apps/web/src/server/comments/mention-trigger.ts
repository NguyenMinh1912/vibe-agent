import "server-only";

import { parseMentions } from "@/lib/comments/mentions";
import type { Agent } from "@/lib/db/schema/agents";
import { findAgentsByNames } from "@/server/agents/agent.repository";
import { createLogger } from "@/server/log";
import {
  isAgentRunning,
  sendAgentMessage,
  startSession,
} from "@/server/sessions";
import { findLatestAgentSessionByAgent } from "@/server/sessions/session.repository";

import {
  createAgentIssueComment,
  postAgentProcessingAck,
} from "./comment.service";

const log = createLogger("mention-trigger");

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
      log.error("mention dispatch failed", err, {
        issueId,
        agentId: agent.id,
        agentName: agent.name,
      });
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
        log.error("failed to post mention-trigger notice", err, {
          issueId,
          parentCommentId,
          agentId: link?.agentId ?? null,
          sessionId: link?.sessionId ?? null,
        });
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

async function dispatchToAgent(args: {
  issueId: string;
  content: string;
  agent: Agent;
  skipSessions: Set<string>;
  handlers: MentionDispatchHandlers;
}): Promise<void> {
  const { issueId, content, agent, skipSessions, handlers } = args;

  const { contentWithoutMentions } = parseMentions(content);

  const existing = await findLatestAgentSessionByAgent(issueId, agent.id);

  if (!existing) {
    // No session yet — start a new one. Pass the user's message through
    // `userMessage` (not `promptTemplateOverride`) so the agent's configured
    // prompt template is still applied: templates that reference
    // `{{user_message}}` interpolate it, and templates that don't have it
    // appended (see `buildOpeningAgentPrompt`) so it's never dropped.
    if (contentWithoutMentions) {
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        userMessage: contentWithoutMentions,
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

  if (!contentWithoutMentions) {
    await handlers.postNotice(NEEDS_MESSAGE_NOTICE(agent.name), {
      agentId: agent.id,
      sessionId: existing.id,
    });
    return;
  }

  await sendAgentMessage(existing.id, {
    prompt: contentWithoutMentions,
  });
  await handlers.postAck(agent.id, existing.id);
}
