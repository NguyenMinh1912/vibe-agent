#!/usr/bin/env bash
#
# Blue/green deploy for the vibe-agent web app.
#
# The app runs on the HOST via `pnpm start` (one process per color, on
# different ports). Postgres also runs on the host — only nginx is in Docker.
# The active color is selected by rewriting nginx/conf.d/upstream.conf and
# reloading nginx.
#
# Process supervision: each color's `pnpm start` PID is recorded in
# state/app-<color>.pid (logs in state/logs/app-<color>.log). The script
# kills the previous color's PID on switch.
#
# Flow:
#   1. Read state/active-color → pick the OTHER color as the deploy target.
#      (No state yet? Default to blue.)
#   2. pnpm install (frozen) + pnpm build for apps/web.
#   3. Run `pnpm db:migrate` against the host Postgres.
#   4. Start `pnpm start` for the target color on its host port; wait for
#      /api/v1/health.
#   5. Rewrite nginx/conf.d/upstream.conf to point at host.docker.internal:<port>.
#   6. Reload nginx (or start it on first run).
#   7. Stop the previously-active color's process; persist new active color.
#
# Usage:
#   ./local-ci/deploy.sh              # blue↔green toggle
#   ./local-ci/deploy.sh --to blue    # force-deploy a specific color
#   ./local-ci/deploy.sh --rollback   # alias for "deploy the inactive color"
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
WEB_DIR="$REPO_ROOT/apps/web"

STATE_DIR="$SCRIPT_DIR/state"
STATE_FILE="$STATE_DIR/active-color"
LOG_DIR="$STATE_DIR/logs"
UPSTREAM_FILE="$SCRIPT_DIR/nginx/conf.d/upstream.conf"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.yml"

mkdir -p "$STATE_DIR" "$LOG_DIR"

if [ ! -f "$SCRIPT_DIR/.env" ]; then
  echo "ERROR: $SCRIPT_DIR/.env is missing. Copy .env.example to .env and fill it in." >&2
  exit 1
fi

# Load local-ci env (NGINX_PORT, APP_*_PORT, POSTGRES_*).
set -a
# shellcheck disable=SC1091
. "$SCRIPT_DIR/.env"
set +a

APP_BLUE_PORT="${APP_BLUE_PORT:-3001}"
APP_GREEN_PORT="${APP_GREEN_PORT:-3002}"

compose() {
  docker compose -f "$COMPOSE_FILE" "$@"
}

port_for() {
  case "$1" in
    blue)  echo "$APP_BLUE_PORT" ;;
    green) echo "$APP_GREEN_PORT" ;;
    *)     echo "ERROR: bad color: $1" >&2; return 1 ;;
  esac
}

pid_file_for() { echo "$STATE_DIR/app-$1.pid"; }
log_file_for() { echo "$LOG_DIR/app-$1.log"; }

is_running() {
  local pf="$1"
  [ -f "$pf" ] || return 1
  local pid
  pid="$(cat "$pf" 2>/dev/null || true)"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

stop_color() {
  local color="$1"
  local pf
  pf="$(pid_file_for "$color")"
  if is_running "$pf"; then
    local pid
    pid="$(cat "$pf")"
    echo "    stopping app-$color (pid $pid)..."
    kill "$pid" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    if kill -0 "$pid" 2>/dev/null; then
      echo "    SIGKILL app-$color..."
      kill -9 "$pid" 2>/dev/null || true
    fi
  fi
  rm -f "$pf"
}

current=""
if [ -f "$STATE_FILE" ]; then
  current="$(cat "$STATE_FILE" | tr -d '[:space:]')"
fi

target=""
forced=0
while [ $# -gt 0 ]; do
  case "$1" in
    --to)
      target="$2"; forced=1; shift 2 ;;
    --rollback)
      forced=1; shift
      case "$current" in
        blue) target="green" ;;
        green) target="blue" ;;
        *) echo "ERROR: no current deploy to roll back from" >&2; exit 1 ;;
      esac
      ;;
    -h|--help)
      sed -n '2,31p' "$0"; exit 0 ;;
    *)
      echo "Unknown arg: $1" >&2; exit 1 ;;
  esac
done

if [ -z "$target" ]; then
  case "$current" in
    blue)  target="green" ;;
    green) target="blue"  ;;
    *)     target="blue"  ;;
  esac
fi

if [ "$target" != "blue" ] && [ "$target" != "green" ]; then
  echo "ERROR: target must be 'blue' or 'green' (got: $target)" >&2
  exit 1
fi

if [ "$forced" = "1" ] && [ "$target" = "$current" ]; then
  echo "WARN: target color ($target) is already active — redeploying in place" >&2
fi

target_port="$(port_for "$target")"

echo "==> current=${current:-none}  target=$target  port=$target_port"

echo "==> [1/7] Installing dependencies (pnpm install --frozen-lockfile)..."
( cd "$REPO_ROOT" && pnpm install --frozen-lockfile )

echo "==> [2/7] Building web app..."
( cd "$REPO_ROOT" && pnpm --filter @vibe/web build )

echo "==> [3/7] Running database migrations..."
( cd "$WEB_DIR" && pnpm db:migrate )

echo "==> [4/7] Starting app-$target on port $target_port..."
# Make sure the target slot is empty before claiming it.
stop_color "$target"

pf="$(pid_file_for "$target")"
lf="$(log_file_for "$target")"
(
  cd "$WEB_DIR"
  PORT="$target_port" NODE_ENV=production nohup pnpm start \
    > "$lf" 2>&1 &
  echo $! > "$pf"
)
echo "    app-$target started (pid $(cat "$pf"), log: $lf)"

echo "==> [5/7] Waiting for app-$target on http://127.0.0.1:$target_port/api/v1/health..."
deadline=$(( $(date +%s) + 180 ))
while :; do
  if ! is_running "$pf"; then
    echo "ERROR: app-$target process exited. Recent log:" >&2
    tail -n 80 "$lf" >&2 || true
    exit 1
  fi
  if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$target_port/api/v1/health"; then
    echo "    healthy"
    break
  fi
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "ERROR: app-$target did not become healthy in time. Recent log:" >&2
    tail -n 80 "$lf" >&2 || true
    stop_color "$target"
    exit 1
  fi
  sleep 2
done

echo "==> [6/7] Pointing nginx upstream at host.docker.internal:$target_port..."
cat > "$UPSTREAM_FILE" <<EOF
# Generated by local-ci/deploy.sh — do not edit by hand.
# Active color: $target  ($(date -u +%Y-%m-%dT%H:%M:%SZ))
upstream app_active {
  server host.docker.internal:$target_port;
}
EOF

if [ -n "$(compose ps -q nginx 2>/dev/null || true)" ]; then
  compose exec -T nginx nginx -t
  compose exec -T nginx nginx -s reload
  echo "    nginx reloaded"
else
  compose up -d nginx
  echo "    nginx started"
fi

echo "==> [7/7] Persisting active color and stopping old replica..."
echo "$target" > "$STATE_FILE"

if [ -n "$current" ] && [ "$current" != "$target" ]; then
  stop_color "$current"
fi

port="${NGINX_PORT:-8080}"

echo ""
echo "=========================================="
echo "  Deploy complete."
echo "  Active color : $target  (pnpm start, pid $(cat "$pf"))"
echo "  App URL      : http://localhost:$port"
echo "  Health       : http://localhost:$port/api/v1/health"
echo "  Log          : $lf"
echo "=========================================="
