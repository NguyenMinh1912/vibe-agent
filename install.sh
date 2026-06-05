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
#   --bin-dir <path>       Where to put the `vibe` launcher (default ~/.local/bin).
#   --no-cli               Don't install the `vibe` command onto your PATH.
#   --interactive          Run the guided prompt flow instead of zero-config.
#   -h, --help             Show this help.
#
# Private repos: set GITHUB_TOKEN (a token with 'repo' read scope). The
# script itself must also be fetched with auth — raw URLs 404 for private
# repos. Bootstrap it through the API instead:
#
#   export GITHUB_TOKEN=ghp_xxx
#   curl -fsSL -H "Authorization: Bearer $GITHUB_TOKEN" \
#        -H "Accept: application/vnd.github.raw" \
#        https://api.github.com/repos/NguyenMinh1912/vibe-agent/contents/install.sh \
#     | bash
#
# Env overrides:
#   GITHUB_TOKEN     Token used for private-repo metadata + asset downloads.
#   VIBE_REPO        GitHub owner/repo to pull releases from.
#   VIBE_VERSION     Release tag to install (same as --version).
#   VIBE_INSTALL_DIR Install dir (same as --install-dir).
#   VIBE_BIN_DIR     Where to put the `vibe` launcher (same as --bin-dir).

set -euo pipefail

REPO="${VIBE_REPO:-NguyenMinh1912/vibe-agent}"
VERSION="${VIBE_VERSION:-latest}"
INSTALL_DIR="${VIBE_INSTALL_DIR:-$HOME/.vibe-agent/app}"
BIN_DIR="${VIBE_BIN_DIR:-$HOME/.local/bin}"
CLI_NAME="vibe"
LINK_CLI=1

# Args we consume here; the rest pass through to `vibe-agent install`.
PASSTHROUGH=()

bold() { printf '\033[1m%s\033[0m' "$1"; }
info() { printf '  %s\n' "$1"; }
err() { printf '\033[31merror:\033[0m %s\n' "$1" >&2; }

usage() {
  sed -n '3,32p' "$0" | sed 's/^# \{0,1\}//'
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
    --bin-dir)
      [ "$#" -ge 2 ] || { err "--bin-dir requires a value"; exit 2; }
      BIN_DIR="$2"; shift 2 ;;
    --bin-dir=*)
      BIN_DIR="${1#*=}"; shift ;;
    --no-cli)
      LINK_CLI=0; shift ;;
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

# Resolve the release JSON (latest or a specific tag). Going through the API
# — not the public download URL — is what makes private repos work: the
# token authorises both the metadata read and the asset download below.
if [ "$VERSION" = "latest" ]; then
  printf '  Resolving latest release of %s...\n' "$(bold "$REPO")"
  REL_URL="https://api.github.com/repos/${REPO}/releases/latest"
else
  REL_URL="https://api.github.com/repos/${REPO}/releases/tags/${VERSION}"
fi

REL_JSON="$(api_get "$REL_URL" 2>/dev/null || true)"
if [ -z "$REL_JSON" ] || printf '%s' "$REL_JSON" | grep -q '"status": *"404"\|"message": *"Not Found"'; then
  err "could not read release '${VERSION}' of ${REPO}."
  info "If the repo is private, set GITHUB_TOKEN to a token with 'repo' read scope."
  info "Otherwise pass --version <tag> or check that a release exists."
  exit 1
fi

# Node (a prerequisite) parses JSON reliably — no jq needed.
json_field() {
  # $1 = top-level field name (e.g. tag_name)
  printf '%s' "$REL_JSON" | FIELD="$1" node -e \
    'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s)[process.env.FIELD]??""))}catch{}})'
}
asset_api_url() {
  # $1 = asset name. Prints the API download URL for that asset, if present.
  printf '%s' "$REL_JSON" | NAME="$1" node -e \
    'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const a=(JSON.parse(s).assets||[]).find(x=>x.name===process.env.NAME);process.stdout.write(a?a.url:"")}catch{}})'
}

TAG="$(json_field tag_name)"
if [ -z "${TAG:-}" ]; then
  err "could not resolve the release tag for ${REPO}."
  exit 1
fi

ASSET="vibe-agent-${TAG}-${OS}-${ARCH}.tar.gz"
ASSET_URL="$(asset_api_url "$ASSET")"
if [ -z "$ASSET_URL" ]; then
  err "release ${TAG} has no asset for ${OS}-${ARCH} (looked for ${ASSET})."
  exit 1
fi

# --- Download + verify + unpack -------------------------------------------

TMP_DIR="$(mktemp -d)"
cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT

# Download through the API asset endpoint (Accept: octet-stream). This
# resolves private-repo assets with the token; public repos work without one.
dl_asset() {
  # $1 = asset API url, $2 = output path
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    curl -fSL -H "Authorization: Bearer ${GITHUB_TOKEN}" \
      -H "Accept: application/octet-stream" "$1" -o "$2"
  else
    curl -fSL -H "Accept: application/octet-stream" "$1" -o "$2"
  fi
}

printf '  Downloading %s...\n' "$(bold "$ASSET")"
if ! dl_asset "$ASSET_URL" "${TMP_DIR}/${ASSET}"; then
  err "failed to download asset ${ASSET}"
  info "If the repo is private, set GITHUB_TOKEN to a token with 'repo' read scope."
  exit 1
fi

# Checksum is best-effort: verify when the release publishes one.
SUM_URL="$(asset_api_url "${ASSET}.sha256")"
if [ -n "$SUM_URL" ] && dl_asset "$SUM_URL" "${TMP_DIR}/${ASSET}.sha256" 2>/dev/null; then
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
# Resolve to an absolute path so the launcher we generate below keeps
# working no matter which directory `vibe` is invoked from.
INSTALL_DIR="$(cd "$INSTALL_DIR" && pwd)"
tar -xzf "${TMP_DIR}/${ASSET}" -C "$INSTALL_DIR"

CLI_ENTRY="${INSTALL_DIR}/cli.js"
if [ ! -f "$CLI_ENTRY" ]; then
  err "release tarball did not contain cli.js at ${CLI_ENTRY}"
  exit 1
fi

# --- Install the `vibe` command onto the user's PATH -----------------------

# Pick the shell rc file new login shells will source, so the PATH edit
# survives across sessions.
detect_profile() {
  case "$(basename "${SHELL:-}")" in
    zsh) printf '%s' "$HOME/.zshrc" ;;
    bash)
      # macOS login shells read .bash_profile; Linux reads .bashrc.
      if [ "$OS" = "darwin" ] && [ -f "$HOME/.bash_profile" ]; then
        printf '%s' "$HOME/.bash_profile"
      else
        printf '%s' "$HOME/.bashrc"
      fi ;;
    *) printf '%s' "$HOME/.profile" ;;
  esac
}

# Append a PATH export to the user's shell rc once (marker-guarded so
# re-running the installer never duplicates the line).
ensure_path_in_profile() {
  local marker="# Added by vibe-agent install.sh"
  local line="export PATH=\"${BIN_DIR}:\$PATH\""
  local profile
  profile="$(detect_profile)"
  if grep -qsF "$marker" "$profile" 2>/dev/null; then
    return 0
  fi
  printf '\n%s\n%s\n' "$marker" "$line" >> "$profile"
  printf '  Added %s to your PATH in %s\n' "$(bold "$BIN_DIR")" "$(bold "$profile")"
  printf '  Run %s (or restart your shell) to start using %s.\n' \
    "$(bold "source $profile")" "$(bold "$CLI_NAME")"
}

# Drop a launcher into BIN_DIR that forwards to the unpacked cli.js, then
# make sure BIN_DIR is reachable on PATH.
link_cli() {
  [ "$LINK_CLI" -eq 1 ] || return 0
  mkdir -p "$BIN_DIR"
  local launcher="${BIN_DIR}/${CLI_NAME}"
  cat > "$launcher" <<EOF
#!/usr/bin/env bash
# vibe-agent CLI launcher — generated by install.sh. Do not edit.
# Tell the CLI which command name to print in its hints so the guidance
# matches how this machine was set up (e.g. \`vibe\`, not \`pnpm vibe\`).
export VIBE_CLI_NAME="${CLI_NAME}"
exec node "${CLI_ENTRY}" "\$@"
EOF
  chmod +x "$launcher"
  printf '  Installed the %s command to %s\n' "$(bold "$CLI_NAME")" "$(bold "$launcher")"

  # Already on PATH for this shell → assume the profile is set up too.
  case ":${PATH}:" in
    *":${BIN_DIR}:"*) return 0 ;;
  esac
  ensure_path_in_profile
}

link_cli

# --- Run the installer -----------------------------------------------------

# Tell the installer which command to print in its "Manage" summary so the
# guidance matches how this machine was actually set up.
if [ "$LINK_CLI" -eq 1 ]; then
  export VIBE_CLI_NAME="$CLI_NAME"
else
  export VIBE_CLI_NAME="node ${CLI_ENTRY}"
fi

printf '\n  %s\n\n' "$(bold "Running vibe-agent install...")"
exec node "$CLI_ENTRY" install ${PASSTHROUGH[@]+"${PASSTHROUGH[@]}"}
