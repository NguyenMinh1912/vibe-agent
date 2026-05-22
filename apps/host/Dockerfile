# syntax=docker/dockerfile:1.7

# ---------- Local host agent ----------
# This image runs `apps/host` (the `vibe-agent` CLI) — the long-running
# process that owns the ProcessHost (node-pty), git worktrees, the
# Claude Code CLI, and the SQLite outbox on a user's machine. It dials
# a paired web app over WS and posts agent events back through the
# outbox relay; there is no inbound HTTP port.
#
# Build from the repo root so the pnpm workspace context is available:
#   docker build -f apps/host/Dockerfile -t vibe-agent:host .

# ---------- Base image ----------
# Debian slim gives a glibc base that better-sqlite3's and node-pty's
# prebuilt binaries resolve cleanly against, and the runtime tools the
# host shells out to (git, gh, claude) all install via apt or npm here.
FROM node:20-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# Pin pnpm to a version that supports both Node 20 and lockfile v9.
# Corepack's "latest" pnpm now requires Node 22+, so leaving this
# unpinned breaks the build.
ARG PNPM_VERSION=10.30.2
RUN corepack enable \
 && corepack prepare pnpm@${PNPM_VERSION} --activate
WORKDIR /app

# ---------- Dependencies ----------
# Install the full workspace (incl. devDeps) so we can build the host
# bundle with tsup. better-sqlite3 may need to compile from source when
# no prebuilt is available — keep python3/make/g++ around for that.
FROM base AS deps
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/host/package.json ./apps/host/
COPY apps/web/package.json ./apps/web/
COPY packages/host-protocol/package.json ./packages/host-protocol/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter vibe-agent... --filter @vibe/host-protocol...

# ---------- Build ----------
# tsup bundles @vibe/host-protocol (noExternal) and emits dist/cli.js
# with a node shebang. External runtime deps (better-sqlite3, ws, hono,
# @hono/node-server, zod) are resolved from node_modules at runtime.
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/host/node_modules ./apps/host/node_modules
COPY --from=deps /app/packages/host-protocol/node_modules ./packages/host-protocol/node_modules
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/host-protocol ./packages/host-protocol
COPY apps/host ./apps/host
RUN pnpm --filter vibe-agent build

# ---------- Production deps only ----------
# A second install with --prod drops devDeps (tsup, tsx, eslint, the
# @vibe/host-protocol workspace package which is already bundled into
# dist/cli.js, etc.) so the runtime image only carries what the bundle
# actually requires.
FROM base AS prod-deps
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/host/package.json ./apps/host/
COPY apps/web/package.json ./apps/web/
COPY packages/host-protocol/package.json ./packages/host-protocol/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter vibe-agent...

# ---------- Runtime ----------
FROM node:20-bookworm-slim AS runner
WORKDIR /app/apps/host

# Runtime tools the host shells out to via child_process:
#   - git           : creates/removes per-issue worktrees, diffs
#   - gh            : `gh pr create` from the host (optional but expected)
#   - openssh-client: lets the embedded git use SSH remotes
#   - ca-certificates: HTTPS for git, npm, the outbox relay, agent WS
#   - procps        : provides `pgrep`, the EPERM fallback path in
#                     ProcessHost's killProcessTree
#   - tini          : reaps zombies — every session spawns a PTY shell +
#                     claude + tail + tool subprocesses
# (tmux removed in VIBE-188 — PTY handling moved to the prebuilt
#  node-pty addon shipped in node_modules.)
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
        git \
        openssh-client \
        ca-certificates \
        curl \
        gnupg \
        procps \
        tini \
 && mkdir -p -m 755 /etc/apt/keyrings \
 && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
        | gpg --dearmor -o /etc/apt/keyrings/githubcli-archive-keyring.gpg \
 && chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg \
 && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
        > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends gh \
 && apt-get purge -y --auto-remove curl gnupg \
 && rm -rf /var/lib/apt/lists/*

# Install the Claude Code CLI globally so `claude` is on PATH. Pin via
# the CLAUDE_CODE_VERSION build arg for reproducible images.
ARG CLAUDE_CODE_VERSION=latest
RUN npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force

ENV NODE_ENV=production \
    HOST_DB_PATH=/data/host.db \
    CLAUDE_BIN=claude

# Bundled CLI + the production node_modules it resolves at runtime.
# better-sqlite3's compiled .node binding is in apps/host/node_modules
# and was built against the same node:20-bookworm-slim base, so it
# loads cleanly here without a rebuild.
COPY --from=builder   /app/apps/host/dist          ./dist
COPY --from=prod-deps /app/node_modules            /app/node_modules
COPY --from=prod-deps /app/apps/host/node_modules  ./node_modules
COPY --from=builder   /app/apps/host/package.json  ./package.json

# Persistent paths the user is expected to mount as volumes:
#   /data       - SQLite outbox + agent events (HOST_DB_PATH)
#   /workspace  - parent dir of the git repos this host operates on;
#                 the absolute path inside the container must match
#                 the `repoPath` configured in the web app's project
#                 settings (worktrees land at <repoPath>.worktrees/)
#   ~/.claude   - Claude Code per-user config + auth
RUN mkdir -p /data /workspace /home/node/.claude \
 && chown -R node:node /app /data /workspace /home/node

USER node

VOLUME ["/data", "/home/node/.claude"]

# tini reaps zombie children. The host spawns PTY shells (via node-pty),
# claude, tail, git, and gh as long- and short-lived subprocesses;
# without tini they'd accumulate as defunct entries under PID 1.
#
# `node dist/cli.js` is part of the entrypoint (not CMD) so that
# `docker run vibe-agent-host --help` and similar pass-through flags
# work, while env vars (VIBE_HOST_KEY / VIBE_WEB_URL / HOST_DB_PATH)
# remain the primary configuration path.
ENTRYPOINT ["/usr/bin/tini", "--", "node", "dist/cli.js"]
CMD []
