import { PROTOCOL_VERSION } from "@vibe/host-protocol";

import { startAgentClient } from "./agent-client";
import { loadHostConfig, type HostConfig } from "./config";
import { countCicdOutbox } from "./ci-cd/repository";
import { reconcileCicdRuns } from "./ci-cd/reconciler";
import { closeHostDb, openHostDb } from "./db";
import { createLogger } from "./lib/log";
import {
  startAgentEventOutboxRelay,
  startCicdEventOutboxRelay,
  type RelayHandle,
} from "./outbox/relay";

// Streaming registration kept for the agent runtime's internal use —
// the WS streaming server that used to consume these has been retired
// alongside the rest of the legacy HTTP boundary. Keeping the
// registrations is harmless and avoids ripping out the registry on a
// follow-up commit.
import { agentEventsStream } from "./streaming/agent-events";
import { echoStream } from "./streaming/echo";
import { registerStream } from "./streaming/registry";
import { terminalOutputStream } from "./streaming/terminal-output";

const log = createLogger("host");

let streamsRegistered = false;
function registerStreamsOnce(): void {
  if (streamsRegistered) return;
  registerStream("echo", echoStream);
  registerStream("terminal-output", terminalOutputStream);
  registerStream("agent-events", agentEventsStream);
  streamsRegistered = true;
}

export type StartHostServiceOptions = {
  /** Web app base URL for the outbox relay + agent link. Falls back to APP_URL. */
  webBaseUrl?: string;
};

export type HostServiceHandle = {
  stop: () => Promise<void>;
};

/**
 * Boot the host service. There is no inbound HTTP boundary anymore —
 * the host dials a web app over the agent-link WS for RPC and posts
 * its outbox to the web's ingest endpoint. Both transports use the
 * same per-host API key (`VIBE_HOST_KEY`), so only that env var (plus
 * a web URL) is needed to come up.
 */
export async function startHostService(
  options: StartHostServiceOptions = {},
): Promise<HostServiceHandle> {
  let config: HostConfig;
  try {
    config = loadHostConfig({ appUrl: options.webBaseUrl });
  } catch (err) {
    log.error("refusing to start", err);
    process.exit(1);
  }

  // Open the host-local SQLite store before the relay or agent client
  // start. Crashes the process if the DB can't be opened or migrations
  // fail — callers MUST be able to assume getHostDb() works for the
  // lifetime of the service.
  openHostDb(config.dbPath);
  log.info("sqlite store ready", { path: config.dbPath });
  log.info("protocol", { version: PROTOCOL_VERSION });

  registerStreamsOnce();

  // CI/CD reconciler must run BEFORE the outbox relay so any catch-up
  // events (synthesised step_finished / run_finished for runs whose
  // tmux is gone) are queued before the relay's first tick — otherwise
  // the relay races the reconciler and web's view of the run can be
  // briefly inconsistent. See VIBE-145 plan §12 risk 4.
  try {
    await reconcileCicdRuns();
  } catch (err) {
    log.error("ci-cd reconciler failed", err);
  }

  // Outbox relays drain agent_events / event_outbox and
  // cicd_event_outbox to the web's ingest endpoints. When no app URL
  // is configured (e.g. dev with the web app off) events still queue
  // durably in SQLite and drain on the next boot — there's no other
  // writer/reader for the outbox so nothing is lost.
  //
  // A common dev footgun was setting only VIBE_WEB_URL — the agent
  // link came up, runs could be triggered, but the relay sat disabled
  // and CI/CD events stayed in SQLite forever (VIBE-154). HostConfig
  // resolves both with the same fallback order so the link and relay
  // can't diverge.
  const relayHandles: RelayHandle[] = [];
  const cicdBacklog = countCicdOutbox();
  if (config.appUrl) {
    relayHandles.push(
      startAgentEventOutboxRelay({
        webBaseUrl: config.appUrl,
        apiKey: config.apiKey,
      }),
    );
    relayHandles.push(
      startCicdEventOutboxRelay({
        webBaseUrl: config.appUrl,
        apiKey: config.apiKey,
      }),
    );
    log.info("outbox relays online", { target: config.appUrl });
    if (cicdBacklog > 0) {
      log.info("ci-cd events queued at startup — relay will drain", {
        count: cicdBacklog,
      });
    }
  } else {
    const msg =
      "no app URL configured — outbox relays disabled (set APP_URL or VIBE_WEB_URL; events stay queued in SQLite)";
    if (cicdBacklog > 0) {
      log.error(
        msg,
        new Error(
          `${cicdBacklog} ci-cd events are already queued and will not reach the web app until a URL is configured.`,
        ),
        { queued: cicdBacklog },
      );
    } else {
      log.info(msg);
    }
  }

  // VIBE-87 agent link. The host dials the paired web app and serves
  // RPC calls back over the same WS. `VIBE_WEB_URL` overrides the
  // relay's URL when the two endpoints differ; in the common case a
  // single `APP_URL` configures both.
  let agentClientHandle: { stop: () => void } | null = null;
  if (config.webUrl) {
    agentClientHandle = startAgentClient({
      webUrl: config.webUrl,
      apiKey: config.apiKey,
    });
    log.info("agent link online", { target: config.webUrl });
  } else {
    log.info("no web URL configured — agent link disabled (set APP_URL or VIBE_WEB_URL)");
  }

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    log.info("received signal, shutting down", { signal });
    if (agentClientHandle) {
      try {
        agentClientHandle.stop();
      } catch (err) {
        log.error("error stopping agent client", err);
      }
    }
    for (const handle of relayHandles) {
      try {
        await handle.stop();
      } catch (err) {
        log.error("error stopping relay", err);
      }
    }
    try {
      closeHostDb();
    } catch (err) {
      log.error("error closing sqlite", err);
    }
    process.exit(0);
  };
  process.once("SIGINT", (s) => void shutdown(s));
  process.once("SIGTERM", (s) => void shutdown(s));

  return {
    async stop() {
      if (agentClientHandle) {
        try {
          agentClientHandle.stop();
        } catch {
          // best-effort
        }
      }
      for (const handle of relayHandles) {
        try {
          await handle.stop();
        } catch {
          // best-effort
        }
      }
      try {
        closeHostDb();
      } catch {
        // best-effort
      }
    },
  };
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
