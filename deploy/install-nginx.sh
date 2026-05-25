#!/usr/bin/env bash
#
# One-time setup: render deploy/nginx/vibe-agent.conf.template into
# /etc/nginx/conf.d/vibe-agent.conf and seed an initial upstream include
# pointing at the blue slot. Idempotent — safe to re-run after editing
# deploy/.env (e.g. to change NGINX_PORT) or the template.
#
# Run before the first deploy:
#   ./deploy/install-nginx.sh
#
# After this, ./deploy.sh handles all future blue/green flips.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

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
: "${NGINX_TEST_CMD:=sudo nginx -t}"
: "${NGINX_RELOAD_CMD:=sudo nginx -s reload}"
: "${APP_BLUE_PORT:=3001}"

NGINX_CONF_DIR="$(dirname "$NGINX_UPSTREAM_CONF")"
SERVER_CONF="$NGINX_CONF_DIR/vibe-agent.conf"

for tool in nginx envsubst; do
  command -v "$tool" >/dev/null 2>&1 \
    || { echo "ERROR: '$tool' not found on PATH." >&2; exit 1; }
done

echo "==> Rendering server block to $SERVER_CONF"
rendered="$(mktemp)"
NGINX_PORT="$NGINX_PORT" NGINX_UPSTREAM_CONF="$NGINX_UPSTREAM_CONF" \
  envsubst '${NGINX_PORT} ${NGINX_UPSTREAM_CONF}' \
  < "$SCRIPT_DIR/nginx/vibe-agent.conf.template" \
  > "$rendered"

if [ -w "$NGINX_CONF_DIR" ]; then
  mv "$rendered" "$SERVER_CONF"
else
  sudo mv "$rendered" "$SERVER_CONF"
fi

# Seed the upstream include if it doesn't exist yet. deploy.sh will
# overwrite it on the first deploy anyway, but nginx needs *something*
# at this path the first time `nginx -t` runs.
if [ ! -f "$NGINX_UPSTREAM_CONF" ]; then
  echo "==> Seeding $NGINX_UPSTREAM_CONF (blue / port $APP_BLUE_PORT)"
  seed="$(mktemp)"
  cat > "$seed" <<EOF
# Initial seed written by install-nginx.sh.
# deploy.sh rewrites this file on every blue/green flip.
upstream vibe_agent_web {
  server 127.0.0.1:$APP_BLUE_PORT;
}
EOF
  if [ -w "$NGINX_CONF_DIR" ]; then
    mv "$seed" "$NGINX_UPSTREAM_CONF"
  else
    sudo mv "$seed" "$NGINX_UPSTREAM_CONF"
  fi
fi

# Some distros ship /etc/nginx/sites-enabled/default which also binds
# port 80 as default_server and will collide with our listen 3000
# default_server only if NGINX_PORT=80. Warn but don't auto-remove.
if [ "$NGINX_PORT" = 80 ] && [ -e /etc/nginx/sites-enabled/default ]; then
  echo "WARN: /etc/nginx/sites-enabled/default exists and NGINX_PORT=80." >&2
  echo "      You probably want to disable it: sudo rm /etc/nginx/sites-enabled/default" >&2
fi

echo "==> Testing nginx config"
eval "$NGINX_TEST_CMD"

echo "==> Reloading nginx"
eval "$NGINX_RELOAD_CMD"

echo ""
echo "Installed. nginx is now listening on port $NGINX_PORT."
echo "Next: ./deploy/deploy.sh"
