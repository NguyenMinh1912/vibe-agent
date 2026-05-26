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

## Installation

The supported install path is **clone the source and run the bundled
installer**. It provisions an embedded Postgres, runs migrations, seeds
your first admin user, and starts the web app — one command, no Docker,
no system Postgres.

> **Supported platforms.** Linux (Ubuntu 22.04+) and Windows via WSL2.
> The macOS code paths exist but are not yet verified on Darwin.
> Native Windows is not supported.

### Step 1 — Prerequisites

Install these on the machine before you start:

| Tool | Version | Install (Ubuntu / WSL2) |
| ---- | ------- | ----------------------- |
| Node.js | 20+ | `nvm install 20 && nvm use 20` |
| pnpm | 10+ | `corepack enable pnpm` |
| git | any recent | `sudo apt-get install -y git` |
| unzip | any | `sudo apt-get install -y unzip` |
| tar with xz | any | `sudo apt-get install -y tar xz-utils` |
| [Claude Code CLI](https://github.com/anthropics/claude-code) | latest | follow upstream — needed at runtime, not install time |

Optional:

- **`gh`** — only needed if you want vibe-agent to open pull requests.
- **`code`** — VS Code CLI, only needed for "Open in editor".

You do **not** need Docker or a system Postgres install — the installer
downloads and supervises an embedded Postgres 16 cluster in your data
directory.

The installer runs a prerequisite check at the start and fails fast
with the exact `apt-get` / `nvm` command to fix anything missing.

### Step 2 — Clone and install workspace dependencies

```bash
git clone <repo-url> vibe-agent
cd vibe-agent
pnpm install
```

`pnpm install` may take 2–3 minutes the first time — it also compiles
the `node-pty` native addon.

### Step 3 — Run the installer

```bash
pnpm vibe install
```

You'll be walked through six prompts:

| # | Prompt | Default |
| - | ------ | ------- |
| 1 | Data directory | `~/.vibe-agent` |
| 2 | Web app port | `3000` |
| 3 | Embedded Postgres port | `54329` (loopback only) |
| 4 | Deployment mode | `Standalone` (recommended) |
| 5 | Admin email + password | — |
| 6 | Install systemd unit (boot on startup)? | No |

The installer then:

1. ✓ Checks prerequisites
2. ✓ Downloads Postgres 16 binaries (~30 MB, one-time)
3. ✓ Initialises the cluster and starts it on the chosen port
4. ✓ Creates the `vibe_agent` database
5. ✓ Writes `~/.vibe-agent/secrets.env` (mode `0600`)
6. ✓ Runs 64 Drizzle migrations
7. ✓ Inserts your admin user
8. ✓ Builds the Next.js production bundle
9. ✓ Starts the web app and probes `http://localhost:<port>/` until it responds

At the end you'll see the admin password printed **once** — copy it.
It's not stored anywhere else.

### Step 4 — Log in

Open `http://localhost:<port>` (default `http://localhost:3000`) and
sign in with the admin email + password from the summary.

### Step 5 — Lifecycle commands

```bash
pnpm vibe status              # show what's running (pids + ports)
pnpm vibe stop                # stop web + postgres
pnpm vibe start               # bring them back up
pnpm vibe logs --follow       # tail web + postgres logs
pnpm vibe logs --service web  # only the web log
pnpm vibe uninstall           # stop services (data dir preserved)
pnpm vibe uninstall --purge   # stop services AND delete the data dir
```

`pnpm vibe …` auto-rebuilds the installer CLI when its source is newer
than `apps/host/dist/cli.js`, so you never have to remember
`pnpm host:build` separately.

### Non-interactive / scripted installs

Every prompt has a CLI flag. For CI or unattended provisioning:

```bash
pnpm vibe install \
  --non-interactive --yes \
  --data-dir /var/lib/vibe-agent \
  --port 3000 --db-port 54329 \
  --admin-email you@example.com \
  --admin-password 'pickAStrongOne' \
  --autostart
```

Other useful flags:

- `--postgres external --db-url postgres://…` — bring your own Postgres
  instead of the embedded one
- `--skip-build` — skip `next build` (when the bundle is already built)
- `--skip-start` — provision DB + config only; don't launch the web app
- `--db-listen <ip>` — bind embedded Postgres to a non-loopback address
  (you'll get a warning — only do this if you know what you're doing)

Full flag reference: `pnpm vibe install --help`.

### Optional: autostart on boot

Pass `--autostart` (or answer yes to prompt 6) to have the installer
render a systemd unit (`/etc/systemd/system/vibe-agent.service`) on
Linux or a launchd plist (`~/Library/LaunchAgents/com.vibeagent.app.plist`)
on macOS. When not running as root the installer can't install the unit
itself — it prints the exact `sudo systemctl …` commands to copy/paste.

---

## Manual setup (advanced)

Skip this section unless you specifically need it. The installer above
is the supported path.

If you'd rather drive everything yourself — bring-your-own Postgres,
running against a hosted DB, or hacking on `apps/web` without the
installer in the way — set it up by hand:

```bash
# 1. Install workspace deps
pnpm install

# 2. Start a Postgres (the bundled compose is fine for local dev)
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
| `pnpm vibe ...`    | One-stop installer + lifecycle CLI        |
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

### Installer (`pnpm vibe …`)

- **`port <N> is already in use on 127.0.0.1`** — something else is bound
  to the web or Postgres port you chose. The interactive installer
  offers the next free port; in non-interactive mode pass a different
  `--port` / `--db-port`.
- **`web app did not respond on http://… within 60s`** — the installer
  starts the web app and probes it. On timeout it prints the last 20
  lines of `<data-dir>/web/web.log` so you can see the real error. Run
  `pnpm vibe logs --service web` for more.
- **`Existing install detected at <data-dir>`** — re-running `install`
  on a populated data dir is intentionally refused. Use `pnpm vibe
  start` (to bring up an existing install), or pass `--data-dir <new>`,
  or `pnpm vibe uninstall --purge` first.
- **`unzip / tar with xz` missing** — the installer needs both to unpack
  the embedded Postgres bundle. `sudo apt-get install -y unzip xz-utils`.
- **`Could not find a vibe-agent web app to run`** — `pnpm vibe install`
  must be run from inside the cloned repo (workspace mode). It is not
  yet usable via plain `npx vibe-agent install` outside the source tree.

### Runtime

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
