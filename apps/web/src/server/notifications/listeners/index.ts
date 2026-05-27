import "server-only";

import { commentEventBus } from "@/server/comments/comment.events";
import { sessionEventBus } from "@/server/sessions/session.events";

import { EventNotificationListener } from "../notification.listener";
import { agentQuestionRule } from "./agent-question-rule";
import { commentCreatedRule } from "./comment-rule";
import { sessionRunFinishedRule } from "./session-rule";

// Pin to globalThis so a re-import (Next.js HMR, repeated dev-server
// reloads) doesn't double-subscribe and end up sending each notification
// twice. Same trick the event buses use.
const g = globalThis as typeof globalThis & {
  __vibeNotificationListener?: EventNotificationListener;
};

export function ensureNotificationListenerWired(): EventNotificationListener {
  if (g.__vibeNotificationListener) return g.__vibeNotificationListener;
  const listener = new EventNotificationListener()
    .bind(commentEventBus, commentCreatedRule)
    .bind(sessionEventBus, sessionRunFinishedRule)
    .bind(sessionEventBus, agentQuestionRule);
  g.__vibeNotificationListener = listener;
  return listener;
}

ensureNotificationListenerWired();
