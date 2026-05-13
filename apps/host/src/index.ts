import { PROTOCOL_VERSION } from "@vibe/host-protocol";

import { startAgentClient } from "./agent-client";
import { countCicdOutbox } from "./ci-cd/repository";
import { reconcileCicdRuns } from "./ci-cd/reconciler";
import { closeHostDb, openHostDb, resolveDbPath } from "./db";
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
  const agentApiKey = process.env.VIBE_HOST_KEY?.trim();
  if (!agentApiKey) {
    console.error(
      "[host] refusing to start: VIBE_HOST_KEY is required " +
        "(pair this host with a web app via the /hosts UI to mint one)",
    );
    process.exit(1);
  }

  // Open the host-local SQLite store before the relay or agent client
  // start. Crashes the process if the DB can't be opened or migrations
  // fail — callers MUST be able to assume getHostDb() works for the
  // lifetime of the service.
  openHostDb();
  console.log(`[host] sqlite store ready at ${resolveDbPath()}`);
  console.log(`[host] protocol ${PROTOCOL_VERSION}`);

  registerStreamsOnce();

  // CI/CD reconciler must run BEFORE the outbox relay so any catch-up
  // events (synthesised step_finished / run_finished for runs whose
  // tmux is gone) are queued before the relay's first tick — otherwise
  // the relay races the reconciler and web's view of the run can be
  // briefly inconsistent. See VIBE-145 plan §12 risk 4.
  try {
    await reconcileCicdRuns();
  } catch (err) {
    console.error("[host] ci-cd reconciler failed:", err);
  }

  // Outbox relays drain agent_events / event_outbox and
  // cicd_event_outbox to the web's ingest endpoints. When no app URL
  // is configured (e.g. dev with the web app off) events still queue
  // durably in SQLite and drain on the next boot — there's no other
  // writer/reader for the outbox so nothing is lost.
  //
  // URL resolution mirrors the agent-link below: APP_URL is the
  // primary, VIBE_WEB_URL the fallback. A common dev footgun was
  // setting only VIBE_WEB_URL — the agent link came up, runs could be
  // triggered, but the relay sat disabled and CI/CD events stayed in
  // SQLite forever (VIBE-154).
  const relayHandles: RelayHandle[] = [];
  const webBaseUrl = (
    options.webBaseUrl ??
    process.env.APP_URL ??
    process.env.VIBE_WEB_URL
  )?.trim();
  const cicdBacklog = countCicdOutbox();
  if (webBaseUrl) {
    relayHandles.push(
      startAgentEventOutboxRelay({ webBaseUrl, apiKey: agentApiKey }),
    );
    relayHandles.push(
      startCicdEventOutboxRelay({ webBaseUrl, apiKey: agentApiKey }),
    );
    console.log(`[host] outbox relays -> ${webBaseUrl}`);
    if (cicdBacklog > 0) {
      console.log(
        `[host] ${cicdBacklog} ci-cd events queued at startup — relay will drain`,
      );
    }
  } else {
    const msg =
      "[host] no app URL configured — outbox relays disabled " +
      "(set APP_URL or VIBE_WEB_URL; events stay queued in SQLite)";
    if (cicdBacklog > 0) {
      console.error(
        `${msg}. ${cicdBacklog} ci-cd events are already queued and will not reach the web app until a URL is configured.`,
      );
    } else {
      console.log(msg);
    }
  }

  // VIBE-87 agent link. The host dials the paired web app and serves
  // RPC calls back over the same WS. `VIBE_WEB_URL` overrides the
  // relay's URL when the two endpoints differ; in the common case a
  // single `APP_URL` configures both.
  const agentWebUrl = (process.env.VIBE_WEB_URL ?? webBaseUrl)?.trim();
  let agentClientHandle: { stop: () => void } | null = null;
  if (agentWebUrl) {
    agentClientHandle = startAgentClient({
      webUrl: agentWebUrl,
      apiKey: agentApiKey,
    });
    console.log(`[host] agent link -> ${agentWebUrl}`);
  } else {
    console.log(
      "[host] no web URL configured — agent link disabled (set APP_URL or VIBE_WEB_URL)",
    );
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
    for (const handle of relayHandles) {
      try {
        await handle.stop();
      } catch (err) {
        console.error("[host] error stopping relay:", err);
      }
    }
    try {
      closeHostDb();
    } catch (err) {
      console.error("[host] error closing sqlite:", err);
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
