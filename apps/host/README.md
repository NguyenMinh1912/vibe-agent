# vibe-agent

Local host agent for [vibe-agent](https://github.com/NguyenMinh1912/vibe-agent).

The web app delegates host-touching work (running `claude`, managing
tmux, driving git worktrees, creating pull requests) to this process.
The host **dials** the web app over a single WebSocket — there's no
inbound HTTP port. The same per-host API key authenticates both the WS
link and the outbox relay that posts agent events back to the web's
ingest endpoint.

## Install

```bash
# One-off run
npx vibe-agent --api-key <VIBE_HOST_KEY> --app-url <APP_URL>

# Or install globally
npm install -g vibe-agent
vibe-agent --api-key <VIBE_HOST_KEY> --app-url <APP_URL>
```

Mint the key in the web app's `/hosts` UI ("Add host"). The plaintext
is shown exactly once at creation — copy it into your environment
right away.

## Prerequisites

- Node.js 20+
- `tmux`, `git`, and `claude` (the [Claude Code CLI](https://github.com/anthropics/claude-code)) on `PATH`
- `gh` if you want PR creation

## Flags

| Flag            | Env fallback     | Default          | Description                                            |
| --------------- | ---------------- | ---------------- | ------------------------------------------------------ |
| `--api-key`     | `VIBE_HOST_KEY`  | _(required)_     | Per-host API key (minted by the web app's /hosts UI).  |
| `--app-url`     | `APP_URL`        | _(unset)_        | Web app base URL the host dials + posts events to.     |
| `--db-path`     | `HOST_DB_PATH`   | `./data/host.db` | SQLite file holding agent events + outbox.             |
| `--help`        |                  |                  | Show usage.                                            |
| `--version`     |                  |                  | Print the protocol version.                            |

`VIBE_WEB_URL` overrides `APP_URL` for the WS dial target when the two
endpoints differ. Flags win over env vars when both are present.

## What this process owns

- **Worktrees**: `git worktree add/remove` for each issue.
- **tmux**: one session per agent run; survives web app restarts.
- **Claude**: spawns the `claude` CLI, parses the streaming NDJSON.
- **Filesystem**: directory browser + project file search, scoped to
  configured project roots.
- **Git/PR**: diffs and `gh pr create`.
- **SQLite outbox**: durable event log; the relay POSTs batches to the
  web's `/api/v1/internal/agent-events/ingest` endpoint and retries
  on failure. Events queue here whenever the web app is unreachable
  and drain when it comes back.

The web app stays stateless w.r.t. processes — restart it freely; tmux
+ claude keep running here, and the outbox catches everything that was
produced during the outage.
