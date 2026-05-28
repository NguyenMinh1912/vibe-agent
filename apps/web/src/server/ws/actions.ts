import "server-only";

import type { ActionKind, ActionParams } from "@/lib/ws/protocol";
import {
  getHostContextForSession,
  getHostContextForUser,
  withHostContext,
} from "@/server/host";

import type { ActionContext } from "./registry";

export type ActionHandler<P, R> = (
  params: P,
  ctx: ActionContext,
) => Promise<R> | R;

const handlers: {
  [K in ActionKind]: ActionHandler<ActionParams[K], unknown>;
} = {
  "session-terminal-input": async ({ sessionId, data }) => {
    const ctx = await getHostContextForSession(sessionId);
    await withHostContext(ctx, () => ctx.client.sendInput(sessionId, data));
    return null;
  },

  "session-terminal-resize": async ({ sessionId, cols, rows }) => {
    const ctx = await getHostContextForSession(sessionId);
    await withHostContext(ctx, () =>
      ctx.client.resizeSession(sessionId, cols, rows),
    );
    return null;
  },

  "global-terminal-input": async ({ terminalId, data }, { session }) => {
    const ctx = await getHostContextForUser(session.user.id);
    await withHostContext(ctx, () =>
      ctx.client.sendGlobalTerminalInput(terminalId, session.user.id, data),
    );
    return null;
  },

  "global-terminal-resize": async (
    { terminalId, cols, rows },
    { session },
  ) => {
    const ctx = await getHostContextForUser(session.user.id);
    await withHostContext(ctx, () =>
      ctx.client.resizeGlobalTerminal(terminalId, session.user.id, cols, rows),
    );
    return null;
  },

  "agent-send-message": async ({ sessionId, prompt, model, mode }) => {
    const ctx = await getHostContextForSession(sessionId);
    await withHostContext(ctx, () =>
      ctx.client.sendAgentMessage(sessionId, { prompt, model, mode }),
    );
    return null;
  },

  "agent-cancel-run": async ({ sessionId }) => {
    const ctx = await getHostContextForSession(sessionId);
    await withHostContext(ctx, () => ctx.client.cancelAgentRun(sessionId));
    return null;
  },
};

export function getActionHandler<K extends ActionKind>(
  action: K,
): ActionHandler<ActionParams[K], unknown> | undefined {
  return handlers[action];
}
