# vibe-agent

Local host agent for [vibe-agent](https://github.com/NguyenMinh1912/vibe-agent).

The web app delegates host-touching work (running `claude`, managing
the ProcessHost, driving git worktrees, creating pull requests) to
this process.
The host **dials** the web app over a single WebSocket — there's no
inbound HTTP port. The same per-host API key authenticates both the WS
link and the outbox relay that posts agent events back to the web's
ingest endpoint.

## Install

```bash
# One-off run
npx vibe-agent --api-key <VIBE_HOST_KEY> --web-url <VIBE_WEB_URL>

# Or install globally
npm install -g vibe-agent
vibe-agent --api-key <VIBE_HOST_KEY> --web-url <VIBE_WEB_URL>
```

Mint the key in the web app's `/hosts` UI ("Add host"). The plaintext
is shown exactly once at creation — copy it into your environment
right away.

### Install from the web UI

The `/hosts` "Connect host" flow also offers an **Install on this
server** wizard that spawns the agent on the same machine running the
web app, with the freshly-minted key baked in (no copy/paste). v1
implements the `process` method end-to-end (the agent runs as a child
of the web process); `docker` and `service` (systemd/launchd) options
appear in the picker and are wired up in the API but render as
"not yet implemented" — manual install via the snippets in the key
modal still works for those. Hide the wizard with
`VIBE_ALLOW_LOCAL_INSTALL=false` (multi-tenant SaaS deployments).

## Prerequisites

- Node.js 20+
- `git` and `claude` (the [Claude Code CLI](https://github.com/anthropics/claude-code)) on `PATH`
- `gh` if you want PR creation
- PTY support is bundled (the prebuilt `node-pty` addon) — no system
  tmux required as of VIBE-188.

## Flags

| Flag            | Env fallback     | Default          | Description                                            |
| --------------- | ---------------- | ---------------- | ------------------------------------------------------ |
| `--api-key`     | `VIBE_HOST_KEY`  | _(required)_     | Per-host API key (minted by the web app's /hosts UI).  |
| `--web-url`     | `VIBE_WEB_URL`   | _(unset)_        | Web app base URL the host dials + posts events to.     |
| `--db-path`     | `HOST_DB_PATH`   | `./data/host.db` | SQLite file holding agent events + outbox.             |
| `--help`        |                  |                  | Show usage.                                            |
| `--version`     |                  |                  | Print the protocol version.                            |

Flags win over env vars when both are present.

## What this process owns

- **Worktrees**: `git worktree add/remove` for each issue.
- **ProcessHost**: one node-pty handle per session shell / global
  terminal / project preview; one detached child per CI/CD step.
  Handles live for the lifetime of this process (post-VIBE-188);
  recovery on restart is the same model the Agent SDK runtime
  uses — the web reconciler marks orphan rows as failed.
- **Claude**: spawns the `claude` CLI, parses the streaming NDJSON.
- **Filesystem**: directory browser + project file search, scoped to
  configured project roots.
- **Git/PR**: diffs and `gh pr create`.
- **SQLite outbox**: durable event log; the relay POSTs batches to the
  web's `/api/v1/internal/agent-events/ingest` endpoint and retries
  on failure. Events queue here whenever the web app is unreachable
  and drain when it comes back.

The web app stays stateless w.r.t. processes — restart it freely; the
ProcessHost handles and claude runs keep going here, and the outbox
catches everything that was produced during the outage.
