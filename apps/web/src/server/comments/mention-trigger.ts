import "server-only";

import { agentMentionHandle, parseMentions } from "@/lib/comments/mentions";
import type { Agent } from "@/lib/db/schema/agents";
import {
  findAgentsByIds,
  findAgentsByNames,
} from "@/server/agents/agent.repository";
import { getHostClient, getHostClientForSession } from "@/server/host";
import { createLogger } from "@/server/log";
import {
  isAgentRunning,
  sendAgentMessage,
  startSession,
} from "@/server/sessions";
import { findLatestAgentSessionByAgent } from "@/server/sessions/session.repository";
import {
  appendAttachmentPaths,
  materializeCommentAttachmentsOnHost,
} from "@/server/uploads";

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
// Host with just the upload surface — enough to materialize a comment's
// images so the prompt can reference them by a host-local path.
type UploadCapableHost = {
  saveUpload(input: {
    storageKey: string;
    filename: string;
    contentBase64: string;
  }): Promise<{ absPath: string }>;
};

export type MentionDispatchHandlers = {
  postNotice: (
    body: string,
    link?: { agentId?: string; sessionId?: string },
  ) => Promise<void>;
  postAck: (agentId: string | null, sessionId: string) => Promise<void>;
  // Sessions already handled upstream (e.g. parent-reply forwarding) — we
  // skip mentions that resolve to the same session so we don't double-send.
  skipSessionIds?: Set<string>;
  // Pushes any image attachments onto the target's host and returns their
  // absolute paths there, so they can be appended to the forwarded prompt.
  // Omitted by callers without attachments (e.g. project chat).
  resolveAttachmentPaths?: (host: UploadCapableHost) => Promise<string[]>;
};

export async function dispatchAgentMentions(
  issueId: string,
  content: string,
  handlers: MentionDispatchHandlers,
): Promise<void> {
  const { mentions, handles } = parseMentions(content);
  if (mentions.length === 0 && handles.length === 0) return;

  // Token mentions resolve by agent id (authoritative); legacy bare handles
  // resolve by slug. Fetch both in parallel.
  const [byIdRows, byHandleRows] = await Promise.all([
    findAgentsByIds(mentions.map((m) => m.id)),
    findAgentsByNames(handles),
  ]);
  const byId = new Map<string, Agent>();
  for (const a of byIdRows) byId.set(a.id, a);
  const byHandle = new Map<string, Agent>();
  for (const a of byHandleRows) byHandle.set(agentMentionHandle(a.name), a);

  // Ordered dispatch targets: token mentions first (in their authored
  // order), then any legacy handles. `label` is what a not-found notice
  // shows when the mention can't be resolved.
  const targets: { agent: Agent | null; label: string }[] = [
    ...mentions.map((m) => ({ agent: byId.get(m.id) ?? null, label: m.name })),
    ...handles.map((h) => ({ agent: byHandle.get(h) ?? null, label: h })),
  ];

  const skipSessions = handlers.skipSessionIds ?? new Set<string>();
  const dispatched = new Set<string>();

  for (const { agent, label } of targets) {
    if (!agent) {
      await handlers.postNotice(NOT_FOUND_NOTICE(label));
      continue;
    }
    // A token and a legacy handle can resolve to the same agent — dispatch
    // once.
    if (dispatched.has(agent.id)) continue;
    dispatched.add(agent.id);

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
    resolveAttachmentPaths: (host) =>
      materializeCommentAttachmentsOnHost(parentCommentId, host),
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
    // No session yet — start a new one. Resolve any attached images onto the
    // ambient host (the one the new session will run on) and append their
    // paths to the user's message. Pass the result through `userMessage` (not
    // `promptTemplateOverride`) so the agent's configured prompt template is
    // still applied.
    const imagePaths = handlers.resolveAttachmentPaths
      ? await handlers.resolveAttachmentPaths(getHostClient())
      : [];
    const userMessage = appendAttachmentPaths(contentWithoutMentions, imagePaths);
    if (userMessage) {
      const started = await startSession({
        issueId,
        kind: "agent",
        agentId: agent.id,
        userMessage,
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

  // Push attachments onto the existing session's host so the prompt can
  // reference them by a path the CLI can read.
  const imagePaths = handlers.resolveAttachmentPaths
    ? await handlers.resolveAttachmentPaths(
        await getHostClientForSession(existing.id),
      )
    : [];
  const prompt = appendAttachmentPaths(contentWithoutMentions, imagePaths);

  if (!prompt) {
    await handlers.postNotice(NEEDS_MESSAGE_NOTICE(agent.name), {
      agentId: agent.id,
      sessionId: existing.id,
    });
    return;
  }

  await sendAgentMessage(existing.id, { prompt });
  await handlers.postAck(agent.id, existing.id);
}
