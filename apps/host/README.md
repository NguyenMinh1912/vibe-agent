# vibe-agent

Local host agent for [vibe-agent](https://github.com/NguyenMinh1912/vibe-agent).

The web app calls into this process to run `claude`, manage tmux, drive
git worktrees, and create pull requests. Run it on the machine where
your projects live; the web app talks to it over a token-authenticated
HTTP/WS boundary on loopback (or your private network).

## Install

```bash
# One-off run
npx vibe-agent --token <CONNECT_TOKEN> --app-url <APP_URL>

# Or install globally
npm install -g vibe-agent
vibe-agent --token <CONNECT_TOKEN> --app-url <APP_URL>
```

## Prerequisites

- Node.js 20+
- `tmux`, `git`, and `claude` (the [Claude Code CLI](https://github.com/anthropics/claude-code)) on `PATH`
- `gh` if you want PR creation

## Flags

| Flag            | Env fallback           | Default          | Description                                            |
| --------------- | ---------------------- | ---------------- | ------------------------------------------------------ |
| `--token`       | `HOST_SERVICE_TOKEN`   | _(required)_     | Shared secret matching the web app's token.            |
| `--app-url`     | `WEB_BASE_URL`         | _(unset)_        | Web app base URL events are pushed to.                 |
| `--port`        | `PORT`                 | `4000`           | Local bind port (loopback only — don't expose).        |
| `--db-path`     | `HOST_DB_PATH`         | `./data/host.db` | SQLite file holding agent events + outbox.             |
| `--help`        |                        |                  | Show usage.                                            |
| `--version`     |                        |                  | Print the protocol version.                            |

Flags win over env vars when both are present.

## What this process owns

- **Worktrees**: `git worktree add/remove` for each issue.
- **tmux**: one session per agent run; survives web app restarts.
- **Claude**: spawns the `claude` CLI, parses the streaming NDJSON.
- **Filesystem**: directory browser + project file search, scoped to
  configured project roots.
- **Git/PR**: diffs and `gh pr create`.
- **SQLite outbox**: durable event log; relayed asynchronously to the
  web app's ingest endpoint.

The web app stays stateless w.r.t. processes — restart it freely; tmux
+ claude keep running here.
