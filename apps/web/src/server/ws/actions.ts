import "server-only";

import type { ActionKind, ActionParams } from "@/lib/ws/protocol";
import { getHostClient } from "@/server/host";

import type { ActionContext } from "./registry";

export type ActionHandler<P, R> = (
  params: P,
  ctx: ActionContext,
) => Promise<R> | R;

const handlers: {
  [K in ActionKind]: ActionHandler<ActionParams[K], unknown>;
} = {
  "session-terminal-input": async ({ sessionId, data }) => {
    await getHostClient().sendInput(sessionId, data);
    return null;
  },

  "global-terminal-input": async ({ terminalId, data }, { session }) => {
    await getHostClient().sendGlobalTerminalInput(
      terminalId,
      session.user.id,
      data,
    );
    return null;
  },

  "agent-send-message": async ({ sessionId, prompt, model, mode }) => {
    await getHostClient().sendAgentMessage(sessionId, { prompt, model, mode });
    return null;
  },

  "agent-cancel-run": async ({ sessionId }) => {
    await getHostClient().cancelAgentRun(sessionId);
    return null;
  },
};

export function getActionHandler<K extends ActionKind>(
  action: K,
): ActionHandler<ActionParams[K], unknown> | undefined {
  return handlers[action];
}
