# syntax=docker/dockerfile:1.7

# ---------- Base image ----------
# Debian slim gives us a glibc base that plays nicely with `git`, `tmux`,
# and the Claude Code CLI's spawned subprocesses.
FROM node:20-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

# ---------- Dependencies ----------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ---------- Build ----------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Skip the predev hook — it copies .env.example to .env, which we don't want
# baked into the image.
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

# ---------- Production deps only ----------
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod

# ---------- Runtime ----------
FROM node:20-bookworm-slim AS runner
WORKDIR /app

# Runtime tools the agent shells out to:
#   - git           : creates/removes per-issue worktrees
#   - tmux          : multiplexes Claude sessions inside each worktree
#   - openssh-client: lets the embedded git use SSH remotes
#   - ca-certificates: HTTPS for git/npm
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
        git \
        tmux \
        openssh-client \
        ca-certificates \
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
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder   /app/.next         ./.next
COPY --from=builder   /app/public        ./public
COPY --from=builder   /app/package.json  ./package.json
COPY --from=builder   /app/next.config.ts ./next.config.ts
COPY --from=builder   /app/drizzle       ./drizzle
COPY --from=builder   /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=builder   /app/scripts       ./scripts

# Persistent home for the `node` user — Claude Code stores its config there
# (~/.claude), and per-issue git worktrees default to <repoPath>.worktrees/
# which the user typically mounts as a volume (see docker-compose.prod.yml).
RUN mkdir -p /home/node/.claude /workspace \
 && chown -R node:node /home/node /app /workspace
USER node

EXPOSE 3000

# tini reaps zombie children — important because each session spawns
# tmux + claude + tool subprocesses.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
