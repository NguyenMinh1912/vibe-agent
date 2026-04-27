import "server-only";

import { parseMentions } from "@/lib/comments/mentions";
import type { Agent } from "@/lib/db/schema/agents";
import { findAgentsByNames } from "@/server/agents/agent.repository";
import { isAgentRunning, sendAgentMessage, startSession } from "@/server/sessions";
import { findLatestAgentSessionByAgent } from "@/server/sessions/session.repository";

import {
  createAgentIssueComment,
  postAgentProcessingAck,
} from "./comment.service";

const RUNNING_NOTICE = (name: string) =>
  `@${name} is currently running — wait for it to finish before mentioning it again.`;

const NEEDS_MESSAGE_NOTICE = (name: string) =>
  `Please provide a message for @${name} after the mention.`;

const NOT_FOUND_NOTICE = (handle: string) =>
  `No agent named “${handle}” was found.`;

export type MentionTriggerOptions = {
  // Sessions already handled upstream (e.g. parent-reply forwarding) — we
  // skip mentions that resolve to the same session so we don't double-send.
  skipSessionIds?: Set<string>;
};

export async function triggerCommentMentions(
  issueId: string,
  parentCommentId: string,
  content: string,
  opts: MentionTriggerOptions = {},
): Promise<void> {
  const { handles } = parseMentions(content);
  if (handles.length === 0) return;

  const matched = await findAgentsByNames(handles);
  const byName = new Map<string, Agent>();
  for (const a of matched) byName.set(a.name.toLowerCase(), a);

  const skipSessions = opts.skipSessionIds ?? new Set<string>();

  for (const handle of handles) {
    const agent = byName.get(handle);
    if (!agent) {
      await postNotice(issueId, parentCommentId, NOT_FOUND_NOTICE(handle));
      continue;
    }

    try {
      await dispatchToAgent({
        issueId,
        parentCommentId,
        content,
        agent,
        skipSessions,
      });
    } catch (err) {
      // Don't fail the comment if a single mention dispatch fails.
      console.error(
        `Failed to dispatch @${agent.name} mention on issue ${issueId}`,
        err,
      );
    }
  }
}

async function dispatchToAgent(args: {
  issueId: string;
  parentCommentId: string;
  content: string;
  agent: Agent;
  skipSessions: Set<string>;
}): Promise<void> {
  const { issueId, parentCommentId, content, agent, skipSessions } = args;

  const existing = await findLatestAgentSessionByAgent(issueId, agent.id);

  if (!existing) {
    // No session yet — start the standard build flow. startSession
    // auto-fires the first message using the agent's prompt template +
    // issue title/description.
    const started = await startSession({
      issueId,
      kind: "agent",
      agentId: agent.id,
    });
    await postAgentProcessingAck(
      issueId,
      parentCommentId,
      agent.id,
      started.id,
    );
    return;
  }

  if (skipSessions.has(existing.id)) return;

  if (existing.agentRunStatus === "running" || isAgentRunning(existing.id)) {
    await postNotice(issueId, parentCommentId, RUNNING_NOTICE(agent.name), {
      agentId: agent.id,
      sessionId: existing.id,
    });
    return;
  }

  // Existing session — forward the user message after stripping the
  // mention tokens. If nothing is left, ask the user for a message.
  const { contentWithoutMentions } = parseMentions(content);
  if (!contentWithoutMentions) {
    await postNotice(
      issueId,
      parentCommentId,
      NEEDS_MESSAGE_NOTICE(agent.name),
      { agentId: agent.id, sessionId: existing.id },
    );
    return;
  }

  await sendAgentMessage(existing.id, { prompt: contentWithoutMentions });
  await postAgentProcessingAck(
    issueId,
    parentCommentId,
    agent.id,
    existing.id,
  );
}

async function postNotice(
  issueId: string,
  parentCommentId: string,
  body: string,
  link: { agentId?: string; sessionId?: string } = {},
): Promise<void> {
  try {
    await createAgentIssueComment(
      issueId,
      link.agentId ?? null,
      link.sessionId ?? null,
      body,
      parentCommentId,
    );
  } catch (err) {
    console.error("Failed to post mention-trigger notice", err);
  }
}
