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
  parentCommentId: string;
  content: string;
  agent: Agent;
  skipSessions: Set<string>;
}): Promise<void> {
  const { issueId, parentCommentId, content, agent, skipSessions } = args;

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
      // Use the named template instead of the agent's default template.
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        promptTemplateOverride: templateMatch.template.promptTemplate,
      });
      await postAgentProcessingAck(
        issueId,
        parentCommentId,
        agent.id,
        started.id,
      );
    } else if (contentWithoutMentions) {
      // Direct message with no session — start a session using the direct
      // message as the initial prompt (bypasses default template).
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        promptTemplateOverride: contentWithoutMentions,
      });
      await postAgentProcessingAck(
        issueId,
        parentCommentId,
        agent.id,
        started.id,
      );
    } else {
      // No message — start with the default template (existing behaviour).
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
    }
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

  if (templateMatch) {
    // Named template matched — resolve variables using the issue context and
    // send the rendered prompt to the existing session.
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
    });
    await sendAgentMessage(existing.id, { prompt });
    await postAgentProcessingAck(
      issueId,
      parentCommentId,
      agent.id,
      existing.id,
    );
    return;
  }

  // No template match — existing session: forward the user message directly.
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
