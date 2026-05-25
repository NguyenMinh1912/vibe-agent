#!/usr/bin/env bash
#
# Flip nginx back to the inactive slot (assuming it's still running).
# Use this immediately after a bad deploy, before the drain step stops
# the old slot. Once the old slot's tmux window is gone, rollback is no
# longer possible — re-deploy the previous commit instead.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_DIR="$SCRIPT_DIR/state"
ACTIVE_FILE="$STATE_DIR/active_color"

if [ ! -f "$SCRIPT_DIR/.env" ]; then
  echo "ERROR: $SCRIPT_DIR/.env is missing." >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
. "$SCRIPT_DIR/.env"
set +a

: "${NGINX_UPSTREAM_CONF:=/etc/nginx/conf.d/vibe-agent-upstream.conf}"
: "${NGINX_RELOAD_CMD:=sudo nginx -s reload}"
: "${NGINX_TEST_CMD:=sudo nginx -t}"
: "${APP_BLUE_PORT:=3001}"
: "${APP_GREEN_PORT:=3002}"
: "${TMUX_SESSION:=vibe-agent-web}"
: "${HEALTH_PATH:=/api/v1/health}"

if [ ! -f "$ACTIVE_FILE" ]; then
  echo "ERROR: no active color recorded — nothing to roll back from." >&2
  exit 1
fi

cur="$(cat "$ACTIVE_FILE")"
case "$cur" in
  blue)  prev=green; prev_port="$APP_GREEN_PORT" ;;
  green) prev=blue;  prev_port="$APP_BLUE_PORT"  ;;
  *) echo "ERROR: unexpected active color: $cur" >&2; exit 1 ;;
esac

if ! tmux has-session -t "$TMUX_SESSION" 2>/dev/null \
   || ! tmux list-windows -t "$TMUX_SESSION" -F '#W' 2>/dev/null | grep -Fxq "$prev"; then
  echo "ERROR: previous slot '$prev' is no longer running — rollback impossible." >&2
  exit 1
fi

if ! curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$prev_port$HEALTH_PATH"; then
  echo "WARN: previous slot '$prev' is not responding on port $prev_port. Continuing anyway."
fi

echo "Rolling back: $cur -> $prev (port $prev_port)"

tmp="$(mktemp)"
cat > "$tmp" <<EOF
# Managed by deploy/rollback.sh — overwritten on next deploy.
upstream vibe_agent_web {
  server 127.0.0.1:$prev_port;
}
EOF
if [ -w "$(dirname "$NGINX_UPSTREAM_CONF")" ]; then
  mv "$tmp" "$NGINX_UPSTREAM_CONF"
else
  sudo mv "$tmp" "$NGINX_UPSTREAM_CONF"
fi

eval "$NGINX_TEST_CMD" >/dev/null
eval "$NGINX_RELOAD_CMD"
echo "$prev" > "$ACTIVE_FILE"

echo "Rolled back. Active slot is now $prev. The (broken) $cur slot is still"
echo "running in tmux — inspect with: tmux attach -t $TMUX_SESSION"
echo "Stop it manually with: tmux kill-window -t $TMUX_SESSION:$cur"
