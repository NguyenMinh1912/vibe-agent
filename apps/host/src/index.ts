import type { Server } from "node:http";

import { serve } from "@hono/node-server";
import {
  AgentCancelRequestSchema,
  AgentCleanupRequestSchema,
  AgentReattachRequestSchema,
  AgentRunRequestSchema,
  BrowseFolderRequestSchema,
  CreateFolderRequestSchema,
  CreatePullRequestRequestSchema,
  EnsureIssueWorktreeRequestSchema,
  GetDiffRequestSchema,
  OpenEditorRequestSchema,
  PROTOCOL_VERSION,
  RemoveIssueWorktreeRequestSchema,
  SearchProjectFilesRequestSchema,
  TmuxBootstrapRequestSchema,
  TmuxHasSessionRequestSchema,
  TmuxKillSessionRequestSchema,
  TmuxSendKeysRequestSchema,
} from "@vibe/host-protocol";
import { Hono } from "hono";

import { cleanupAgentRun } from "./agent/cleanup";
import {
  cancelAgentRun,
  listActiveAgentRuns,
  reattachAgentRun,
  startAgentRun,
} from "./agent/runtime";
import { startAgentClient } from "./agent-client";
import { bearerAuth } from "./auth";
import { closeHostDb, openHostDb, resolveDbPath } from "./db";
import { getDiff } from "./diff";
import { openInVSCode } from "./editor";
import { browseFolder } from "./filesystem/browse";
import { createFolder } from "./filesystem/create-folder";
import { searchProjectFiles } from "./filesystem/search";
import { toErrorBody } from "./lib/error";
import { createPullRequest } from "./pr";
import { startOutboxRelay, type RelayHandle } from "./outbox/relay";
import { agentEventsStream } from "./streaming/agent-events";
import { echoStream } from "./streaming/echo";
import { registerStream } from "./streaming/registry";
import { attachStreamingServer } from "./streaming/server";
import { terminalOutputStream } from "./streaming/terminal-output";
import {
  tmuxBootstrap,
  tmuxHasSession,
  tmuxKillSession,
  tmuxSendKeyRaw,
  tmuxSendKeysLiteral,
} from "./tmux";
import {
  ensureIssueWorktree,
  removeIssueWorktree,
} from "./worktree";

const SERVICE_NAME = "vibe-agent";

// Streams are global registry entries keyed by name; registering twice
// for the same name throws, so guard against accidental re-registration
// when startHostService is invoked more than once in a process.
let streamsRegistered = false;
function registerStreamsOnce(): void {
  if (streamsRegistered) return;
  registerStream("echo", echoStream);
  registerStream("terminal-output", terminalOutputStream);
  registerStream("agent-events", agentEventsStream);
  streamsRegistered = true;
}

export type StartHostServiceOptions = {
  /** Loopback bind port. Falls back to PORT env / 4000. */
  port?: number;
  /** Shared secret. Falls back to HOST_SERVICE_TOKEN. */
  token?: string;
  /** Web app base URL for the outbox relay. Falls back to APP_URL. */
  webBaseUrl?: string;
};

export type HostServiceHandle = {
  port: number;
  stop: () => Promise<void>;
};

export async function startHostService(
  options: StartHostServiceOptions = {},
): Promise<HostServiceHandle> {
  const token = options.token ?? process.env.HOST_SERVICE_TOKEN;
  if (!token) {
    console.error(
      "[host] refusing to start: token is missing " +
        "(set HOST_SERVICE_TOKEN or pass --token)",
    );
    process.exit(1);
  }

  // Open the host-local SQLite store before any HTTP routes are
  // registered. Crashes the process if the DB can't be opened or
  // migrations fail — callers MUST be able to assume getHostDb() works
  // for the lifetime of the service.
  openHostDb();
  console.log(`[host] sqlite store ready at ${resolveDbPath()}`);

  const app = buildApp(token);
  registerStreamsOnce();

  const port = options.port ?? Number(process.env.PORT ?? 4000);
  const server = serve({ fetch: app.fetch, port }, (info) => {
    console.log(
      `[host] listening on http://127.0.0.1:${info.port} ` +
        `(protocol ${PROTOCOL_VERSION})`,
    );
  });

  // We don't enable HTTP/2 in the serve() options, so the returned
  // server is always a node:http Server. Narrow it for the WS upgrade
  // handler, which is HTTP/1.1-only.
  attachStreamingServer({ server: server as Server, token });

  // Outbox relay — drains agent_events / event_outbox to the web app's
  // ingest endpoint. Disabled when no app URL is configured (mostly for
  // dev when running host without web), in which case events still pile
  // up in SQLite and are delivered on the next boot with one set.
  let relayHandle: RelayHandle | null = null;
  const webBaseUrl = (options.webBaseUrl ?? process.env.APP_URL)?.trim();
  if (webBaseUrl) {
    relayHandle = startOutboxRelay({ webBaseUrl, token });
    console.log(`[host] outbox relay -> ${webBaseUrl}`);
  } else {
    console.log(
      "[host] no app URL configured — outbox relay disabled (events stay queued in SQLite)",
    );
  }

  // VIBE-87 agent link. When the operator has paired this host with a
  // web app via the `/hosts` UI, the generated API key lives in
  // VIBE_HOST_KEY and we dial that web app to receive RPC calls. This
  // is additive — the legacy inbound HTTP server above stays up, so any
  // call site that still uses `HOST_SERVICE_URL` keeps working until M2
  // ports the remaining RPCs onto the agent link. The web URL falls
  // back to APP_URL so a single env var configures both the outbox
  // relay and the agent link in the common case.
  let agentClientHandle: { stop: () => void } | null = null;
  const agentWebUrl = (
    process.env.VIBE_WEB_URL ?? webBaseUrl
  )?.trim();
  const agentApiKey = process.env.VIBE_HOST_KEY?.trim();
  if (agentWebUrl && agentApiKey) {
    agentClientHandle = startAgentClient({
      webUrl: agentWebUrl,
      apiKey: agentApiKey,
    });
    console.log(`[host] agent link -> ${agentWebUrl}`);
  }

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    console.log(`[host] received ${signal}, shutting down`);
    if (agentClientHandle) {
      try {
        agentClientHandle.stop();
      } catch (err) {
        console.error("[host] error stopping agent client:", err);
      }
    }
    if (relayHandle) {
      try {
        await relayHandle.stop();
      } catch (err) {
        console.error("[host] error stopping relay:", err);
      }
    }
    try {
      closeHostDb();
    } catch (err) {
      console.error("[host] error closing sqlite:", err);
    }
    server.close(() => process.exit(0));
  };
  process.once("SIGINT", (s) => void shutdown(s));
  process.once("SIGTERM", (s) => void shutdown(s));

  return {
    port,
    async stop() {
      if (agentClientHandle) {
        try {
          agentClientHandle.stop();
        } catch {
          // best-effort
        }
      }
      if (relayHandle) {
        try {
          await relayHandle.stop();
        } catch {
          // best-effort
        }
      }
      try {
        closeHostDb();
      } catch {
        // best-effort
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function buildApp(token: string): Hono {
  const app = new Hono();

  // Translate thrown HostErrors into structured JSON the web's HTTP
  // client can rehydrate into ApiError. Catches everything else as 500.
  app.onError((err, c) => {
    const { body, status } = toErrorBody(err);
    return c.json(body, status as 400 | 401 | 403 | 404 | 409 | 422 | 500);
  });

  // Public liveness probe. Outside the auth middleware so orchestrators
  // don't need the token.
  app.get("/health", (c) =>
    c.json({ ok: true as const, version: PROTOCOL_VERSION, name: SERVICE_NAME }),
  );

  app.use("*", bearerAuth(token));

  // All authenticated endpoints live under /v1 so we have room to evolve.
  const v1 = new Hono();

  // Same payload as /health, but behind auth — this is what the web's
  // HostClient calls. Two paths exist on purpose: liveness vs functional.
  v1.get("/health", (c) =>
    c.json({ ok: true as const, version: PROTOCOL_VERSION, name: SERVICE_NAME }),
  );

  // Empty for now. Phase 5 wires this to the real run registry once the
  // agent runtime moves into this service.
  v1.get("/sessions/running", (c) => c.json([]));

  // ---- Filesystem ----------------------------------------------------

  v1.get("/filesystem/browse", async (c) => {
    const input = BrowseFolderRequestSchema.parse({
      path: c.req.query("path"),
    });
    return c.json(await browseFolder(input));
  });

  v1.post("/filesystem/search", async (c) => {
    const input = SearchProjectFilesRequestSchema.parse(await c.req.json());
    return c.json(await searchProjectFiles(input));
  });

  v1.post("/filesystem/create-folder", async (c) => {
    const input = CreateFolderRequestSchema.parse(await c.req.json());
    return c.json(await createFolder(input));
  });

  // ---- Editor --------------------------------------------------------

  v1.post("/editor/open", async (c) => {
    const input = OpenEditorRequestSchema.parse(await c.req.json());
    return c.json(await openInVSCode(input));
  });

  // ---- Worktrees -----------------------------------------------------

  v1.post("/worktrees/ensure", async (c) => {
    const input = EnsureIssueWorktreeRequestSchema.parse(await c.req.json());
    return c.json(await ensureIssueWorktree(input));
  });

  v1.post("/worktrees/remove", async (c) => {
    const input = RemoveIssueWorktreeRequestSchema.parse(await c.req.json());
    return c.json(await removeIssueWorktree(input));
  });

  // ---- Diff / PR -----------------------------------------------------

  v1.post("/git/diff", async (c) => {
    const input = GetDiffRequestSchema.parse(await c.req.json());
    return c.json(await getDiff(input));
  });

  v1.post("/git/pr", async (c) => {
    const input = CreatePullRequestRequestSchema.parse(await c.req.json());
    return c.json(await createPullRequest(input));
  });

  // ---- Tmux primitives -----------------------------------------------

  v1.post("/tmux/bootstrap", async (c) => {
    const input = TmuxBootstrapRequestSchema.parse(await c.req.json());
    await tmuxBootstrap(input);
    return c.json({});
  });

  v1.post("/tmux/has-session", async (c) => {
    const input = TmuxHasSessionRequestSchema.parse(await c.req.json());
    return c.json({ exists: await tmuxHasSession(input.name) });
  });

  v1.post("/tmux/kill-session", async (c) => {
    const input = TmuxKillSessionRequestSchema.parse(await c.req.json());
    await tmuxKillSession(input.name);
    return c.json({});
  });

  v1.post("/tmux/send-keys", async (c) => {
    const input = TmuxSendKeysRequestSchema.parse(await c.req.json());
    if (input.raw) {
      await tmuxSendKeyRaw(input.name, input.data);
    } else {
      await tmuxSendKeysLiteral(input.name, input.data);
    }
    return c.json({});
  });

  // ---- Agent runtime -------------------------------------------------

  v1.post("/agent/run", async (c) => {
    const input = AgentRunRequestSchema.parse(await c.req.json());
    return c.json(await startAgentRun(input));
  });

  v1.post("/agent/cancel", async (c) => {
    const input = AgentCancelRequestSchema.parse(await c.req.json());
    await cancelAgentRun(input.sessionId);
    return c.json({});
  });

  v1.post("/agent/reattach", async (c) => {
    const input = AgentReattachRequestSchema.parse(await c.req.json());
    reattachAgentRun(input);
    return c.json({});
  });

  v1.get("/agent/active", (c) => c.json({ runs: listActiveAgentRuns() }));

  v1.post("/agent/cleanup", async (c) => {
    const input = AgentCleanupRequestSchema.parse(await c.req.json());
    await cleanupAgentRun(input);
    return c.json({});
  });

  app.route("/v1", v1);
  return app;
}

// When run directly (e.g. `tsx src/index.ts`), boot from env. The CLI
// entry (./cli.ts) takes precedence and calls startHostService() with
// parsed args, so this branch only fires for the legacy `pnpm dev` path.
const isMain =
  typeof process.argv[1] === "string" &&
  /\bsrc[\\/]index\.[jt]s$/.test(process.argv[1]);
if (isMain) {
  void startHostService();
}
