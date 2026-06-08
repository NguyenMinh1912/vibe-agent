# syntax=docker/dockerfile:1.7

# ---------- Base image ----------
# Debian slim gives us a glibc base that plays nicely with `git`, the
# prebuilt node-pty addon, and the Claude Code CLI's spawned subprocesses.
FROM node:20-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

# ---------- Dependencies ----------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/
COPY apps/host/package.json ./apps/host/
# apps/docs is a separate, independently-deployed site that is NOT built or
# shipped in this image. Its manifest is copied only so `--frozen-lockfile`
# can reconcile the workspace; nothing from it reaches the runtime stage.
COPY apps/docs/package.json ./apps/docs/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ---------- Build ----------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=deps /app/apps/host/node_modules ./apps/host/node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @vibe/web build

# ---------- Production deps only ----------
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/
COPY apps/host/package.json ./apps/host/
# See the deps stage: copied only to satisfy --frozen-lockfile, never shipped.
COPY apps/docs/package.json ./apps/docs/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod

# ---------- Runtime ----------
FROM node:20-bookworm-slim AS runner
WORKDIR /app

# Runtime tools the agent shells out to:
#   - git           : creates/removes per-issue worktrees
#   - openssh-client: lets the embedded git use SSH remotes
#   - ca-certificates: HTTPS for git/npm
#   - procps        : provides `pgrep`, the EPERM fallback path in
#                     ProcessHost's killProcessTree
# (tmux removed in VIBE-188 — PTY handling moved to node-pty, the
#  prebuilt binary ships in node_modules.)
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
        git \
        openssh-client \
        ca-certificates \
        procps \
        tini \
 && rm -rf /var/lib/apt/lists/*

# Install the Claude Code CLI globally so `claude` is on PATH.
# Pin via the CLAUDE_CODE_VERSION build arg if you want reproducible builds.
ARG CLAUDE_CODE_VERSION=latest
RUN npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    CLAUDE_BIN=claude

# Copy production artifacts. We deliberately do NOT use Next's `standalone`
# output because the project hasn't opted into it; copying node_modules keeps
# things explicit and matches `pnpm start` (= `next start`).
COPY --from=prod-deps /app/node_modules                  ./node_modules
COPY --from=prod-deps /app/apps/web/node_modules         ./apps/web/node_modules
COPY --from=builder   /app/apps/web/.next                ./apps/web/.next
COPY --from=builder   /app/apps/web/public               ./apps/web/public
COPY --from=builder   /app/apps/web/package.json         ./apps/web/package.json
COPY --from=builder   /app/apps/web/next.config.ts       ./apps/web/next.config.ts
COPY --from=builder   /app/apps/web/drizzle              ./apps/web/drizzle
COPY --from=builder   /app/apps/web/drizzle.config.ts    ./apps/web/drizzle.config.ts
COPY --from=builder   /app/apps/web/scripts              ./apps/web/scripts
COPY --from=builder   /app/package.json                  ./package.json
COPY --from=builder   /app/pnpm-workspace.yaml           ./pnpm-workspace.yaml

# Persistent home for the `node` user — Claude Code stores its config there
# (~/.claude), and per-issue git worktrees default to <repoPath>.worktrees/
# which the user typically mounts as a volume (see docker-compose.prod.yml).
RUN mkdir -p /home/node/.claude /workspace \
 && chown -R node:node /home/node /app /workspace
USER node

EXPOSE 3000

WORKDIR /app/apps/web

# tini reaps zombie children — each session spawns a PTY shell, the
# Claude Code CLI, and tool subprocesses.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
