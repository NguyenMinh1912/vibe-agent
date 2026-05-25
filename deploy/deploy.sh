#!/usr/bin/env bash
#
# Zero-downtime blue/green deploy for the vibe-agent web app.
#
# Architecture:
#   - nginx (host-installed, not Docker) listens on ${NGINX_PORT} (3000).
#   - The Next.js app runs on the host inside a tmux session named
#     ${TMUX_SESSION} (default: vibe-agent-web). The session owns two
#     windows — `blue` and `green` — bound to ${APP_BLUE_PORT} and
#     ${APP_GREEN_PORT}. Only one is "active" at a time.
#   - This script builds the new release, starts it in the *inactive*
#     window, health-checks it, then rewrites the nginx upstream include
#     to point at the new slot and reloads nginx. After a drain delay,
#     the old slot is stopped.
#
# Usage:
#   ./deploy/deploy.sh                # full deploy (build → flip → drain)
#   ./deploy/deploy.sh --skip-build   # reuse existing .next, just flip
#   ./deploy/deploy.sh --skip-migrate # skip pnpm db:migrate
#
# Required: deploy/.env (copy from deploy/.env.example).
# Run install-nginx.sh once before the first deploy.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
WEB_DIR="$REPO_ROOT/apps/web"
STATE_DIR="$SCRIPT_DIR/state"
LOG_DIR="$STATE_DIR/logs"
ACTIVE_FILE="$STATE_DIR/active_color"

SKIP_BUILD=0
SKIP_MIGRATE=0
for arg in "$@"; do
  case "$arg" in
    --skip-build)   SKIP_BUILD=1 ;;
    --skip-migrate) SKIP_MIGRATE=1 ;;
    -h|--help)
      sed -n '1,40p' "$0" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *) echo "unknown arg: $arg" >&2; exit 2 ;;
  esac
done

if [ ! -f "$SCRIPT_DIR/.env" ]; then
  echo "ERROR: $SCRIPT_DIR/.env is missing. Copy .env.example to .env first." >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
. "$SCRIPT_DIR/.env"
set +a

: "${NGINX_PORT:=3000}"
: "${NGINX_UPSTREAM_CONF:=/etc/nginx/conf.d/vibe-agent-upstream.conf}"
: "${NGINX_RELOAD_CMD:=sudo nginx -s reload}"
: "${NGINX_TEST_CMD:=sudo nginx -t}"
: "${APP_BLUE_PORT:=3001}"
: "${APP_GREEN_PORT:=3002}"
: "${TMUX_SESSION:=vibe-agent-web}"
: "${HEALTH_PATH:=/api/v1/health}"
: "${HEALTH_TIMEOUT:=180}"
: "${GRACE_SECONDS:=10}"

mkdir -p "$STATE_DIR" "$LOG_DIR"

for tool in tmux nginx pnpm curl envsubst; do
  command -v "$tool" >/dev/null 2>&1 \
    || { echo "ERROR: '$tool' not found on PATH." >&2; exit 1; }
done

current_color() {
  if [ -f "$ACTIVE_FILE" ]; then
    cat "$ACTIVE_FILE"
  else
    echo ""
  fi
}

next_color() {
  case "$1" in
    blue)  echo green ;;
    green) echo blue ;;
    *)     echo blue ;;  # first deploy
  esac
}

port_for_color() {
  case "$1" in
    blue)  echo "$APP_BLUE_PORT" ;;
    green) echo "$APP_GREEN_PORT" ;;
    *) echo "BUG: unknown color $1" >&2; exit 1 ;;
  esac
}

ensure_session() {
  if ! tmux has-session -t "$TMUX_SESSION" 2>/dev/null; then
    # Detached session with a placeholder shell window — real slot windows
    # are created on demand by start_slot.
    tmux new-session -d -s "$TMUX_SESSION" -n "__bootstrap" "bash"
  fi
}

window_exists() {
  tmux list-windows -t "$TMUX_SESSION" -F '#W' 2>/dev/null | grep -Fxq "$1"
}

stop_slot() {
  local color="$1"
  if window_exists "$color"; then
    echo "    sending SIGINT to $color window for graceful shutdown..."
    tmux send-keys -t "$TMUX_SESSION:$color" C-c 2>/dev/null || true
    # Wait up to 15s for the app to exit (window stays open if remain-on-exit).
    for _ in $(seq 1 15); do
      tmux list-panes -t "$TMUX_SESSION:$color" -F '#{pane_dead}' 2>/dev/null \
        | grep -q '^1$' && break
      sleep 1
    done
    tmux kill-window -t "$TMUX_SESSION:$color" 2>/dev/null || true
  fi
}

start_slot() {
  local color="$1"
  local port
  port="$(port_for_color "$color")"

  # Defensive: window may exist from a previous failed deploy. Replace it.
  if window_exists "$color"; then
    tmux kill-window -t "$TMUX_SESSION:$color" 2>/dev/null || true
  fi

  echo "    starting $color slot on port $port (tmux $TMUX_SESSION:$color)..."
  # remain-on-exit keeps the window around if the app crashes, so the
  # operator can `tmux attach` and see the failure instead of it
  # disappearing silently.
  tmux new-window -t "$TMUX_SESSION" -n "$color" -c "$WEB_DIR"
  tmux set-window-option -t "$TMUX_SESSION:$color" remain-on-exit on >/dev/null
  # Pipe the window's output to a log file in addition to the live pane.
  tmux pipe-pane -t "$TMUX_SESSION:$color" -o "cat >> '$LOG_DIR/$color.log'"
  tmux send-keys -t "$TMUX_SESSION:$color" \
    "PORT=$port NODE_ENV=production exec pnpm start" Enter
}

wait_for_health() {
  local port="$1"
  local color="$2"
  local url="http://127.0.0.1:$port$HEALTH_PATH"
  echo "    waiting for $url (timeout ${HEALTH_TIMEOUT}s)..."
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
  while :; do
    if curl -fsS -o /dev/null --max-time 2 "$url"; then
      echo "    healthy"
      return 0
    fi
    if [ "$(date +%s)" -ge "$deadline" ]; then
      echo "ERROR: $url did not become healthy in time. Recent log:" >&2
      tail -n 80 "$LOG_DIR/$color.log" 2>/dev/null >&2 || true
      return 1
    fi
    sleep 2
  done
}

write_upstream_conf() {
  local port="$1"
  local tmp
  tmp="$(mktemp)"
  cat > "$tmp" <<EOF
# Managed by deploy/deploy.sh — do not edit by hand. Edits get clobbered
# on the next blue/green flip.
upstream vibe_agent_web {
  server 127.0.0.1:$port;
}
EOF
  # Atomic replace, then validate before reload.
  if [ -w "$(dirname "$NGINX_UPSTREAM_CONF")" ]; then
    mv "$tmp" "$NGINX_UPSTREAM_CONF"
  else
    sudo mv "$tmp" "$NGINX_UPSTREAM_CONF"
  fi
}

reload_nginx() {
  echo "    validating nginx config..."
  eval "$NGINX_TEST_CMD" >/dev/null
  echo "    reloading nginx..."
  eval "$NGINX_RELOAD_CMD"
}

CUR="$(current_color)"
NEW="$(next_color "$CUR")"
NEW_PORT="$(port_for_color "$NEW")"

echo "=========================================="
echo "  vibe-agent web deploy"
echo "  current slot : ${CUR:-<none>}"
echo "  new slot     : $NEW (port $NEW_PORT)"
echo "  public port  : $NGINX_PORT"
echo "  tmux session : $TMUX_SESSION"
echo "=========================================="

if [ "$SKIP_BUILD" -eq 0 ]; then
  echo "==> [1/5] pnpm install --frozen-lockfile"
  ( cd "$REPO_ROOT" && pnpm install --frozen-lockfile )

  echo "==> [2/5] pnpm --filter @vibe/web build"
  ( cd "$REPO_ROOT" && pnpm --filter @vibe/web build )
else
  echo "==> [1-2/5] (skipped: --skip-build)"
fi

if [ "$SKIP_MIGRATE" -eq 0 ]; then
  echo "==> [3/5] pnpm db:migrate"
  ( cd "$WEB_DIR" && pnpm db:migrate )
else
  echo "==> [3/5] (skipped: --skip-migrate)"
fi

echo "==> [4/5] starting $NEW slot and health-checking"
ensure_session
start_slot "$NEW"
if ! wait_for_health "$NEW_PORT" "$NEW"; then
  echo "    aborting deploy — stopping $NEW slot, leaving ${CUR:-<none>} active."
  stop_slot "$NEW"
  exit 1
fi

echo "==> [5/5] flipping nginx upstream to $NEW and draining $CUR"
write_upstream_conf "$NEW_PORT"
reload_nginx
echo "$NEW" > "$ACTIVE_FILE"

if [ -n "$CUR" ] && [ "$CUR" != "$NEW" ]; then
  echo "    draining for ${GRACE_SECONDS}s before stopping $CUR..."
  sleep "$GRACE_SECONDS"
  stop_slot "$CUR"
fi

echo ""
echo "=========================================="
echo "  Deploy complete."
echo "  Active slot   : $NEW (127.0.0.1:$NEW_PORT)"
echo "  Public URL    : http://localhost:$NGINX_PORT"
echo "  Health        : http://localhost:$NGINX_PORT$HEALTH_PATH"
echo "  Logs          : $LOG_DIR/$NEW.log"
echo "  Attach tmux   : tmux attach -t $TMUX_SESSION"
echo "=========================================="
