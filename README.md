# vibe-agent

Linear-style task management with deep Claude Code integration. Each
issue spawns one or more headless `claude` sessions, backed by isolated
git worktrees, that you can interact with through a browser-based
terminal.

The project is a **pnpm workspace** with two apps:

- **`apps/web`** — the Next.js app (UI, API routes, business logic).
- **`apps/host`** — a long-running Node service that owns every
  host-side operation: the ProcessHost (node-pty), the `claude` CLI,
  git worktrees, the filesystem, PR creation. Published to npm as
  **`vibe-agent`** so end users can run it locally with
  `npx vibe-agent --token <T> --app-url <U>`.
  The web app reaches it through a typed `HostClient` interface with
  two implementations: in-process (the default — code runs inside the
  Next.js server) and HTTP (every host call crosses to the host service
  over a private boundary).

The full architecture is described in
[`CLAUDE.md`](./CLAUDE.md) and
[`docs/HOST_SERVICE_MIGRATION_PLAN.md`](./docs/HOST_SERVICE_MIGRATION_PLAN.md).

---

## Prerequisites

Tools the **web** app needs:

- **Node.js 20+** and **pnpm 10+** (managed via corepack)
- **Postgres 16** (run via the bundled `docker-compose.dev.yml`)

Tools the **host** processes touch (whether in-process or via
`apps/host`) — these need to be on `PATH`:

- **`git`** (and **`gh`** if you want to create pull requests)
- **`claude`** — the [Claude Code CLI](https://github.com/anthropics/claude-code).
  Pin the version with the `CLAUDE_BIN` env var if you need to.
- **`code`** *(optional)* — VS Code CLI, for "Open in editor" on local
  worktrees. If your project has a `vscodeSshHost` configured, you don't
  need `code` on the server.

(PTY support comes from the prebuilt `node-pty` addon shipped in
`node_modules`; no system tmux required as of VIBE-188.)

---

## Getting started

```bash
# 1. Install dependencies
pnpm install

# 2. Start Postgres
docker compose -f docker-compose.dev.yml up -d

# 3. Run pending migrations
pnpm db:migrate

# 4. (Optional) Seed dev data
pnpm db:seed:dev

# 5. Start the dev server
pnpm dev
```

`pnpm dev` auto-creates `apps/web/.env` from `apps/web/.env.example` on
first run. Open http://localhost:3000.

The default `.env.example` is set up for the **in-process** mode:
everything host-touching runs inside the Next.js server. This is the
quickest path and works as long as `git` and `claude` are on the
machine where you're running `pnpm dev`.

---

## Two run modes

### In-process (default — simplest)

Just run `pnpm dev`. The web app does everything itself.

### Split: web + host agent

Useful when you want to redeploy the web app without interrupting agent
runs, or when the web tier and the claude/ProcessHost tier should live
in different containers.

Pair the host first: in the web UI go to `/hosts`, click "Add host",
and copy the minted `VIBE_HOST_KEY` (shown once). Drop it in
`apps/host/.env`, then:

```bash
# Terminal 1 — host agent (auto-creates apps/host/.env from the example)
pnpm host:dev

# Terminal 2 — web app
pnpm dev

# Verify the link: the host's logs print `[host-agent] connected`,
# and you can round-trip a health RPC:
curl 'http://localhost:3000/api/v1/host-status?hostId=<host-id-from-/hosts>'
```

### Split: web + `npx vibe-agent` (installable CLI)

Same as above, but the host is invoked through its CLI surface instead
of `pnpm host:dev`. Useful when the user running the agent isn't the
same person developing the web app — once `vibe-agent` is published to
npm, they get a one-line install:

```bash
# Anywhere with Node 20+
npx vibe-agent --api-key <VIBE_HOST_KEY> --web-url http://localhost:3000

# Or from inside the workspace, before publish:
pnpm host:build
node apps/host/dist/cli.js --api-key <VIBE_HOST_KEY> --web-url http://localhost:3000

# Available flags
#   --api-key <key>     per-host key minted in the /hosts UI
#   --web-url <url>     web app base URL events are pushed to
#   --db-path <path>    SQLite file (default ./data/host.db)
#   --help, --version
```

The CLI takes the same env vars as the long-form service
(`VIBE_HOST_KEY`, `VIBE_WEB_URL`, `HOST_DB_PATH`) — flags override env
when both are present. `apps/host/.env` is auto-created from
`.env.example` on first `pnpm host:dev`.

The host dials the web app over a single WS (`/api/v1/host-agent`) for
RPC and posts agent events back to `/api/v1/internal/agent-events/ingest`
through the same key. There is no inbound HTTP port on the host. When
no host is paired, every host-touching call (filesystem, worktrees,
sessions, agents, terminals, git/gh, editor) runs in-process.

---

## Scripts

All run from the repo root. Each delegates to the right workspace package
via `pnpm --filter`.

| Script             | What it does                              |
| ------------------ | ----------------------------------------- |
| `pnpm dev`         | Start the Next.js dev server              |
| `pnpm host:dev`    | Start the host service (tsx watch)        |
| `pnpm host:build`  | Build the `vibe-agent` CLI to `dist/`     |
| `pnpm host:cli`    | Run the CLI from source (forwards args)   |
| `pnpm build`       | Build all workspace packages              |
| `pnpm start`       | Run the built Next.js app                 |
| `pnpm typecheck`   | `tsc --noEmit` across all packages        |
| `pnpm lint`        | ESLint across all packages                |
| `pnpm db:migrate`  | Apply pending Drizzle migrations          |
| `pnpm db:generate` | Generate a migration from schema changes  |
| `pnpm db:studio`   | Open Drizzle Studio                       |
| `pnpm db:push`     | Push schema directly (dev convenience)    |
| `pnpm db:seed:dev` | Seed development data                     |

---

## Repository layout

```
apps/
  web/            # Next.js app (UI + API + business logic)
  host/           # Host service (Hono — ProcessHost, claude, git, filesystem)
packages/
  host-protocol/  # Shared Zod schemas + TS types for the wire contract
docs/
  API_ARCHITECTURE.md
  FOLDER_STRUCTURE.md
  HOST_SERVICE_MIGRATION_PLAN.md
docker-compose.dev.yml         # Postgres for local dev
docker-compose.prod-infra.yml  # Postgres for prod
docker-compose.prod.yml        # Postgres + web image for prod
Dockerfile                     # Builds the web app
```

For folder/naming conventions inside `apps/web/src/`, see
[`docs/FOLDER_STRUCTURE.md`](./docs/FOLDER_STRUCTURE.md). For API route
conventions (response envelope, error codes, validation, auth guards),
see [`docs/API_ARCHITECTURE.md`](./docs/API_ARCHITECTURE.md).

---

## Production

The included `Dockerfile` builds the web app as a single image:

```bash
docker build -t vibe-agent:prod .
```

`docker-compose.prod.yml` brings up Postgres + the web container together
and explains the volume mounts you need (a host directory holding your
git repos, plus the persistent `~/.claude` config). See the file's inline
comments for the env-var requirements.

`apps/host` doesn't have a packaged Dockerfile yet — it currently runs
via `pnpm host:dev` (or `tsx src/index.ts` in production). Add it when
you split deployments.

---

## Troubleshooting

- **`claude: command not found`** — install the Claude Code CLI. Set
  `CLAUDE_BIN=/path/to/claude` if it isn't on `PATH`.
- **`node-pty` install fails** — the host depends on the prebuilt
  `@homebridge/node-pty-prebuilt-multiarch` package. If your platform
  doesn't have a prebuild, install the build tools that lib's
  `node-gyp` step expects (`python3`, `make`, a C++ compiler) and
  re-run `pnpm install`.
- **`gh` errors when creating a PR** — run `gh auth login` once on the
  machine that hosts the agent.
- **`host <id> disconnected: ws not open`** — the host agent isn't
  currently dialed in. Confirm `pnpm host:dev` is running, `VIBE_HOST_KEY`
  matches the value in the web's `/hosts` row, and `VIBE_WEB_URL` points
  at the running web app.
