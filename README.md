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

The supported install path is a **one-line script** that downloads a
prebuilt release and runs the bundled installer. No source clone, no
`pnpm install`, no `next build` on your machine — the build already
happened in CI. The installer provisions an embedded Postgres, runs
migrations, auto-creates your admin user, and starts the web app.

```bash
curl -fsSL https://raw.githubusercontent.com/NguyenMinh1912/vibe-agent/main/install.sh | bash
```

That's it — with no flags it installs with sensible defaults and prints
the generated admin email + password **once** at the end. Copy it; it's
not stored anywhere else.

> **Supported platforms.** Linux x64 (incl. Windows via WSL2). Other
> platforms fall back to building from source (see *Manual setup* below).
> A Docker-based install is planned.

### Host prerequisites

`install.sh` checks these up front and, when a package manager is available
(`apt-get`, `dnf`/`yum`, `pacman`, `zypper`, `apk`, or `brew`), installs any
that are missing automatically — so on a fresh box you usually don't install
anything by hand:

| Tool | Version | Used for | Install (Ubuntu / WSL2) |
| ---- | ------- | -------- | ----------------------- |
| curl | any | downloading the release | `sudo apt-get install -y curl` |
| tar | any | unpacking the release | `sudo apt-get install -y tar` |
| git | any | per-issue worktrees | `sudo apt-get install -y git` |
| unzip | any | embedded-Postgres extractor | `sudo apt-get install -y unzip` |
| xz | any | `tar -J` for embedded Postgres | `sudo apt-get install -y xz-utils` |
| [Claude Code CLI](https://github.com/anthropics/claude-code) | latest | running agent sessions | follow upstream — needed at runtime, not install time |

You do **not** need Node.js — the release bundles its own pinned Node runtime
(`runtime/bin/node`) and the installed app runs entirely on it, so it never
depends on whatever Node you happen to have. You also don't need Docker,
pnpm, a system Postgres, or the source tree — the release ships a prebuilt
web app and the installer downloads and supervises an embedded Postgres 16
cluster in your data directory.

Optional: **`gh`** (only to open pull requests) and **`code`** (VS Code
CLI, only for "Open in editor").

### Default config

| Setting | Default |
| ------- | ------- |
| Data directory | `~/.vibe-agent` |
| Install directory | `~/.vibe-agent/app` |
| Web app port | `3000` (auto-bumps if busy) |
| Embedded Postgres port | `54329`, loopback only (auto-bumps if busy) |
| Admin | `admin@vibe-agent.local` + generated password (printed once) |
| Autostart on boot | off |

### Guided install

Want to choose the data directory, ports, deployment mode, and your own
admin credentials? Run the interactive flow:

```bash
curl -fsSL https://raw.githubusercontent.com/NguyenMinh1912/vibe-agent/main/install.sh | bash -s -- --interactive
```

### `install.sh` flags

```
--install-dir <path>   Where to unpack the release (default ~/.vibe-agent/app).
--version <tag>        Release tag to install (default: latest).
--bin-dir <path>       Where to put the `vibe` launcher (default ~/.local/bin).
--no-cli               Don't install the `vibe` command onto your PATH.
--interactive          Run the guided prompt flow instead of the defaults.
```

Anything else is forwarded to `vibe-agent install` — e.g.
`--admin-email you@example.com --admin-password 'pickAStrongOne'`,
`--port 3000`, `--autostart`, or `--postgres external --db-url postgres://…`
to bring your own Postgres. Full reference:
`~/.vibe-agent/app/runtime/bin/node ~/.vibe-agent/app/cli.js install --help`.

### Log in

Open `http://localhost:<port>` (default `http://localhost:3000`) and sign
in with the admin email + password from the install summary.

### Lifecycle commands

`install.sh` puts a `vibe` launcher on your `PATH` (in `~/.local/bin` by
default — override with `--bin-dir`, or skip it with `--no-cli`). If that
directory wasn't already on your `PATH`, the installer adds it to your shell
rc (`~/.bashrc` / `~/.zshrc`); run `source <rc>` or open a new shell, then:

```bash
vibe status              # show what's running (pids + ports)
vibe stop                # stop web + postgres
vibe start               # bring them back up
vibe logs --follow       # tail web + postgres logs
vibe uninstall           # stop services (data dir preserved)
vibe uninstall --purge   # stop services AND delete the data dir
```

If you passed `--no-cli`, invoke the unpacked CLI directly instead, using the
bundled Node — e.g.
`~/.vibe-agent/app/runtime/bin/node ~/.vibe-agent/app/cli.js status`.

### Autostart on boot

Pass `--autostart` to have the installer render a systemd unit
(`/etc/systemd/system/vibe-agent.service`) on Linux or a launchd plist on
macOS. When not running as root it prints the exact `sudo systemctl …`
commands to copy/paste.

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
# Anywhere with Node 22+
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
