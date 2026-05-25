#!/usr/bin/env bash
#
# Deploy the vibe-agent web app.
#
# Flow:
#   1. pnpm install (frozen) + pnpm build for apps/web.
#   2. Run `pnpm db:migrate` against the host Postgres.
#   3. Stop the currently-running process (if any).
#   4. Start `pnpm start`; wait for /api/v1/health.
#
# Usage:
#   ./local-ci/deploy.sh
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
WEB_DIR="$REPO_ROOT/apps/web"

STATE_DIR="$SCRIPT_DIR/state"
LOG_DIR="$STATE_DIR/logs"
PID_FILE="$STATE_DIR/app.pid"
LOG_FILE="$LOG_DIR/app.log"

mkdir -p "$STATE_DIR" "$LOG_DIR"

if [ ! -f "$SCRIPT_DIR/.env" ]; then
  echo "ERROR: $SCRIPT_DIR/.env is missing. Copy .env.example to .env and fill it in." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
. "$SCRIPT_DIR/.env"
set +a

APP_PORT="${APP_PORT:-3000}"

is_running() {
  local pf="$1"
  [ -f "$pf" ] || return 1
  local pid
  pid="$(cat "$pf" 2>/dev/null || true)"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

stop_app() {
  if is_running "$PID_FILE"; then
    local pid
    pid="$(cat "$PID_FILE")"
    echo "    stopping app (pid $pid)..."
    kill "$pid" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    if kill -0 "$pid" 2>/dev/null; then
      echo "    SIGKILL app..."
      kill -9 "$pid" 2>/dev/null || true
    fi
  fi
  rm -f "$PID_FILE"
}

# Force NODE_ENV=production for build/migrate/start so a stray
# NODE_ENV=development in .env doesn't break `next build` (the
# prerender step trips on a non-standard NODE_ENV).
export NODE_ENV=production

echo "==> [1/4] Installing dependencies (pnpm install --frozen-lockfile)..."
( cd "$REPO_ROOT" && pnpm install --frozen-lockfile )

echo "==> [2/4] Building web app..."
( cd "$REPO_ROOT" && pnpm --filter @vibe/web build )

echo "==> [3/4] Running database migrations..."
( cd "$WEB_DIR" && pnpm db:migrate )

echo "==> [4/4] Stopping old process and starting new one on port $APP_PORT..."
stop_app

(
  cd "$WEB_DIR"
  PORT="$APP_PORT" nohup pnpm start \
    > "$LOG_FILE" 2>&1 &
  echo $! > "$PID_FILE"
)
echo "    app started (pid $(cat "$PID_FILE"), log: $LOG_FILE)"

echo "    waiting for http://127.0.0.1:$APP_PORT/api/v1/health..."
deadline=$(( $(date +%s) + 180 ))
while :; do
  if ! is_running "$PID_FILE"; then
    echo "ERROR: app process exited. Recent log:" >&2
    tail -n 80 "$LOG_FILE" >&2 || true
    exit 1
  fi
  if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$APP_PORT/api/v1/health"; then
    echo "    healthy"
    break
  fi
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "ERROR: app did not become healthy in time. Recent log:" >&2
    tail -n 80 "$LOG_FILE" >&2 || true
    stop_app
    exit 1
  fi
  sleep 2
done

echo ""
echo "=========================================="
echo "  Deploy complete."
echo "  App PID  : $(cat "$PID_FILE")"
echo "  App URL  : http://localhost:$APP_PORT"
echo "  Health   : http://localhost:$APP_PORT/api/v1/health"
echo "  Log      : $LOG_FILE"
echo "=========================================="
