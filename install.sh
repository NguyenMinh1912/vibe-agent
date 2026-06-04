#!/usr/bin/env bash
#
# vibe-agent one-time installer.
#
# Downloads a prebuilt release tarball and runs the bundled installer. No
# source clone, no pnpm, no build on this machine — the only host
# prerequisites are Node 20+, curl, and tar.
#
#   curl -fsSL https://raw.githubusercontent.com/NguyenMinh1912/vibe-agent/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/NguyenMinh1912/vibe-agent/main/install.sh | bash -s -- --interactive
#
# install.sh flags (everything else is forwarded to `vibe-agent install`):
#   --install-dir <path>   Where to unpack the release (default ~/.vibe-agent/app).
#   --version <tag>        Release tag to install (default: latest). Env: VIBE_VERSION.
#   --interactive          Run the guided prompt flow instead of zero-config.
#   -h, --help             Show this help.
#
# Env overrides:
#   VIBE_REPO        GitHub owner/repo to pull releases from.
#   VIBE_VERSION     Release tag to install (same as --version).
#   VIBE_INSTALL_DIR Install dir (same as --install-dir).

set -euo pipefail

REPO="${VIBE_REPO:-NguyenMinh1912/vibe-agent}"
VERSION="${VIBE_VERSION:-latest}"
INSTALL_DIR="${VIBE_INSTALL_DIR:-$HOME/.vibe-agent/app}"

# Args we consume here; the rest pass through to `vibe-agent install`.
PASSTHROUGH=()

bold() { printf '\033[1m%s\033[0m' "$1"; }
info() { printf '  %s\n' "$1"; }
err() { printf '\033[31merror:\033[0m %s\n' "$1" >&2; }

usage() {
  sed -n '3,21p' "$0" | sed 's/^# \{0,1\}//'
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --install-dir)
      [ "$#" -ge 2 ] || { err "--install-dir requires a value"; exit 2; }
      INSTALL_DIR="$2"; shift 2 ;;
    --install-dir=*)
      INSTALL_DIR="${1#*=}"; shift ;;
    --version)
      [ "$#" -ge 2 ] || { err "--version requires a value"; exit 2; }
      VERSION="$2"; shift 2 ;;
    --version=*)
      VERSION="${1#*=}"; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      PASSTHROUGH+=("$1"); shift ;;
  esac
done

# --- Prerequisite checks ---------------------------------------------------

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || { err "$1 is required but not found on PATH. $2"; exit 1; }
}

require_cmd curl "Install it with your package manager (e.g. sudo apt-get install -y curl)."
require_cmd tar "Install it with your package manager (e.g. sudo apt-get install -y tar)."
require_cmd node "Install Node 20+ (use nvm: nvm install 20 && nvm use 20)."

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  err "Node 20+ is required (found $(node --version 2>/dev/null || echo 'unknown'))."
  info "Install a newer Node, e.g.: nvm install 20 && nvm use 20"
  exit 1
fi

# --- Platform detection ----------------------------------------------------

os="$(uname -s)"
case "$os" in
  Linux) OS="linux" ;;
  Darwin) OS="darwin" ;;
  *) err "unsupported OS: $os (only Linux and macOS are supported)"; exit 1 ;;
esac

arch="$(uname -m)"
case "$arch" in
  x86_64|amd64) ARCH="x64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) err "unsupported architecture: $arch"; exit 1 ;;
esac

# --- Resolve the release tag ----------------------------------------------

api_get() {
  # GitHub API GET with optional token for higher rate limits.
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    curl -fsSL -H "Authorization: Bearer ${GITHUB_TOKEN}" "$1"
  else
    curl -fsSL "$1"
  fi
}

if [ "$VERSION" = "latest" ]; then
  printf '  Resolving latest release of %s...\n' "$(bold "$REPO")"
  TAG="$(api_get "https://api.github.com/repos/${REPO}/releases/latest" \
    | grep -m1 '"tag_name"' \
    | sed -E 's/.*"tag_name"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/')"
  if [ -z "${TAG:-}" ]; then
    err "could not resolve the latest release tag for ${REPO}."
    info "Pass an explicit tag with --version <tag>, or check that a release exists."
    exit 1
  fi
else
  TAG="$VERSION"
fi

ASSET="vibe-agent-${TAG}-${OS}-${ARCH}.tar.gz"
BASE_URL="https://github.com/${REPO}/releases/download/${TAG}"

# --- Download + verify + unpack -------------------------------------------

TMP_DIR="$(mktemp -d)"
cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT

printf '  Downloading %s...\n' "$(bold "$ASSET")"
if ! curl -fSL "${BASE_URL}/${ASSET}" -o "${TMP_DIR}/${ASSET}"; then
  err "failed to download ${BASE_URL}/${ASSET}"
  info "Verify the release ${TAG} ships an asset for ${OS}-${ARCH}."
  exit 1
fi

# Checksum is best-effort: verify when the release publishes one.
if curl -fsSL "${BASE_URL}/${ASSET}.sha256" -o "${TMP_DIR}/${ASSET}.sha256" 2>/dev/null; then
  printf '  Verifying checksum...\n'
  expected="$(awk '{print $1}' "${TMP_DIR}/${ASSET}.sha256")"
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "${TMP_DIR}/${ASSET}" | awk '{print $1}')"
  else
    actual="$(shasum -a 256 "${TMP_DIR}/${ASSET}" | awk '{print $1}')"
  fi
  if [ "$expected" != "$actual" ]; then
    err "checksum mismatch for ${ASSET}"
    info "expected: ${expected}"
    info "actual:   ${actual}"
    exit 1
  fi
else
  info "No .sha256 published for this release — skipping checksum verification."
fi

printf '  Unpacking to %s...\n' "$(bold "$INSTALL_DIR")"
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR"
tar -xzf "${TMP_DIR}/${ASSET}" -C "$INSTALL_DIR"

CLI_ENTRY="${INSTALL_DIR}/cli.js"
if [ ! -f "$CLI_ENTRY" ]; then
  err "release tarball did not contain cli.js at ${CLI_ENTRY}"
  exit 1
fi

# --- Run the installer -----------------------------------------------------

printf '\n  %s\n\n' "$(bold "Running vibe-agent install...")"
exec node "$CLI_ENTRY" install ${PASSTHROUGH[@]+"${PASSTHROUGH[@]}"}
