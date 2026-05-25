#!/usr/bin/env bash
#
# Show the current blue/green deploy state.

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

: "${NGINX_PORT:=3000}"
: "${NGINX_UPSTREAM_CONF:=/etc/nginx/conf.d/vibe-agent-upstream.conf}"
: "${APP_BLUE_PORT:=3001}"
: "${APP_GREEN_PORT:=3002}"
: "${TMUX_SESSION:=vibe-agent-web}"
: "${HEALTH_PATH:=/api/v1/health}"

active="$(cat "$ACTIVE_FILE" 2>/dev/null || echo '<none>')"

echo "Active slot     : $active"
echo "Public port     : $NGINX_PORT"
echo "Blue  port      : $APP_BLUE_PORT"
echo "Green port      : $APP_GREEN_PORT"
echo "Tmux session    : $TMUX_SESSION"
echo

echo "Tmux windows:"
if tmux has-session -t "$TMUX_SESSION" 2>/dev/null; then
  tmux list-windows -t "$TMUX_SESSION" -F '  #W  (panes=#{window_panes} dead=#{pane_dead})' || true
else
  echo "  (no session)"
fi
echo

echo "Live nginx upstream ($NGINX_UPSTREAM_CONF):"
if [ -r "$NGINX_UPSTREAM_CONF" ]; then
  sed 's/^/  /' "$NGINX_UPSTREAM_CONF"
else
  echo "  (unreadable — try: sudo cat $NGINX_UPSTREAM_CONF)"
fi
echo

echo "Direct health checks:"
for c in blue green; do
  port="$APP_BLUE_PORT"
  [ "$c" = green ] && port="$APP_GREEN_PORT"
  if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$port$HEALTH_PATH"; then
    echo "  $c (127.0.0.1:$port) : OK"
  else
    echo "  $c (127.0.0.1:$port) : down"
  fi
done

echo
if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$NGINX_PORT/__nginx_health"; then
  echo "Public via nginx (127.0.0.1:$NGINX_PORT) : OK"
else
  echo "Public via nginx (127.0.0.1:$NGINX_PORT) : down"
fi
