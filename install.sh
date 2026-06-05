#!/usr/bin/env bash
#
# vibe-agent one-time installer.
#
# Downloads a prebuilt release tarball and runs the bundled installer. No
# source clone, no pnpm, no build on this machine, and no Node required —
# a pinned Node runtime ships inside the release and the installed app runs
# entirely on it. Host prerequisites (curl, tar, git, unzip, xz) are checked
# and, when a package manager is available, installed automatically.
#
#   curl -fsSL https://raw.githubusercontent.com/NguyenMinh1912/vibe-agent/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/NguyenMinh1912/vibe-agent/main/install.sh | bash -s -- --interactive
#
# install.sh flags (everything else is forwarded to `vibe-agent install`):
#   --install-dir <path>   Where to unpack the release (default ~/.vibe-agent/app).
#   --version <tag>        Release tag to install (default: latest). Env: VIBE_VERSION.
#   --bin-dir <path>       Where to put the `vibe` launcher (default ~/.local/bin).
#   --no-cli               Don't install the `vibe` command onto your PATH.
#   --no-cache             Ignore any cached release tarball and always download.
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
#   VIBE_CACHE_DIR   Where to cache downloaded release tarballs
#                    (default ~/.vibe-agent/cache).
#   VIBE_NO_CACHE    Set to any value to disable the download cache.

set -euo pipefail

REPO="${VIBE_REPO:-NguyenMinh1912/vibe-agent}"
VERSION="${VIBE_VERSION:-latest}"
INSTALL_DIR="${VIBE_INSTALL_DIR:-$HOME/.vibe-agent/app}"
BIN_DIR="${VIBE_BIN_DIR:-$HOME/.local/bin}"
CACHE_DIR="${VIBE_CACHE_DIR:-$HOME/.vibe-agent/cache}"
CLI_NAME="vibe"
LINK_CLI=1
# Reuse a previously downloaded release tarball on re-runs; opt out with
# --no-cache or VIBE_NO_CACHE. Avoids re-fetching the release when an install
# fails partway (e.g. a missing dependency) and the user re-runs the script.
USE_CACHE=1
[ -n "${VIBE_NO_CACHE:-}" ] && USE_CACHE=0

# Args we consume here; the rest pass through to `vibe-agent install`.
PASSTHROUGH=()

bold() { printf '\033[1m%s\033[0m' "$1"; }
info() { printf '  %s\n' "$1"; }
err() { printf '\033[31merror:\033[0m %s\n' "$1" >&2; }

usage() {
  sed -n '3,41p' "$0" | sed 's/^# \{0,1\}//'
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
    --no-cache)
      USE_CACHE=0; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      PASSTHROUGH+=("$1"); shift ;;
  esac
done

# --- Prerequisite checks ---------------------------------------------------

# Host commands this install needs. curl + tar are used by this script itself;
# git, unzip and xz are used by the bundled installer (per-issue worktrees and
# the embedded-Postgres extractor, which unpacks .zip and tar -J archives).
# Any that are missing we try to install with the system package manager.
REQUIRED_CMDS="curl tar git unzip xz"

SUDO=""
PKG_MANAGER=""

detect_pkg_manager() {
  if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  fi
  local pm
  for pm in apt-get dnf yum pacman zypper apk brew; do
    if command -v "$pm" >/dev/null 2>&1; then PKG_MANAGER="$pm"; return 0; fi
  done
}

# Package name that provides $1 for the detected manager (only xz differs).
pkg_for() {
  case "$1:$PKG_MANAGER" in
    xz:apt-get) printf 'xz-utils' ;;
    *) printf '%s' "$1" ;;
  esac
}

install_pkg() {
  # $1 = package name. Best-effort; Homebrew refuses to run under sudo.
  case "$PKG_MANAGER" in
    apt-get) $SUDO apt-get install -y "$1" ;;
    dnf) $SUDO dnf install -y "$1" ;;
    yum) $SUDO yum install -y "$1" ;;
    pacman) $SUDO pacman -S --noconfirm "$1" ;;
    zypper) $SUDO zypper install -y "$1" ;;
    apk) $SUDO apk add "$1" ;;
    brew) brew install "$1" ;;
    *) return 1 ;;
  esac
}

# Install any missing required commands; leaves still-missing ones in MISSING.
ensure_dependencies() {
  detect_pkg_manager
  local apt_updated=0 cmd pkg
  MISSING=""
  for cmd in $REQUIRED_CMDS; do
    command -v "$cmd" >/dev/null 2>&1 && continue
    if [ -z "$PKG_MANAGER" ]; then MISSING="${MISSING}${cmd} "; continue; fi
    if [ "$PKG_MANAGER" = "apt-get" ] && [ "$apt_updated" -eq 0 ]; then
      printf '  Refreshing package index...\n'
      $SUDO apt-get update -y >/dev/null 2>&1 || true
      apt_updated=1
    fi
    pkg="$(pkg_for "$cmd")"
    printf '  Installing missing dependency %s...\n' "$(bold "$cmd")"
    install_pkg "$pkg" >/dev/null 2>&1 || true
    command -v "$cmd" >/dev/null 2>&1 || MISSING="${MISSING}${cmd} "
  done
}

ensure_dependencies

# curl + tar are non-negotiable for this script. The rest (git/unzip/xz) the
# bundled installer re-checks with per-mode gating and exact hints, so a failed
# auto-install of those is a warning here, not a hard stop.
for cmd in curl tar; do
  command -v "$cmd" >/dev/null 2>&1 || {
    err "$cmd is required but missing and could not be installed automatically."
    info "Install it with your package manager (e.g. sudo apt-get install -y $cmd) and re-run."
    exit 1
  }
done
for cmd in ${MISSING}; do
  case "$cmd" in
    curl|tar) ;;
    *) info "Could not auto-install $(bold "$cmd") — the installer will recheck it and guide you if it's needed." ;;
  esac
done

# Node is intentionally NOT required: the release bundles its own runtime
# (runtime/bin/node) and we run the installer + launcher with it.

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

# GitHub's /releases/latest only returns the latest *stable* release — it
# 404s when the newest (or only) release is a pre-release or draft. Fall back
# to the /releases list (newest first, pre-releases included) and take the
# most recent entry. per_page=1 keeps it a single-element array, which the
# single-object field parsers below handle unchanged.
if [ "$VERSION" = "latest" ] && [ -z "$REL_JSON" ]; then
  REL_JSON="$(api_get "https://api.github.com/repos/${REPO}/releases?per_page=1" 2>/dev/null || true)"
fi

if [ -z "$REL_JSON" ] || printf '%s' "$REL_JSON" | grep -q '"status": *"404"\|"message": *"Not Found"'; then
  err "could not read release '${VERSION}' of ${REPO}."
  info "If the repo is private, set GITHUB_TOKEN to a token with 'repo' read scope."
  info "Otherwise pass --version <tag> or check that a release exists."
  exit 1
fi

# Parse the two fields we need straight out of the release JSON with POSIX
# tools — install.sh runs before the bundled Node exists, so it can't depend
# on node/jq.
json_field() {
  # $1 = top-level scalar field name (e.g. tag_name).
  printf '%s' "$REL_JSON" \
    | grep -o "\"$1\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" \
    | head -1 \
    | sed "s/.*:[[:space:]]*\"\\([^\"]*\\)\".*/\\1/"
}
asset_api_url() {
  # $1 = asset name. Prints the asset's API `url` (fetched with
  # Accept: octet-stream — the form that resolves private-repo assets).
  # The GitHub API returns pretty-printed JSON, so first flatten newlines,
  # then split the assets array into one object per line on `{`. Each asset's
  # "url" (its API url) and "name" both precede its nested "uploader" object,
  # so they land on the same line; keep the object whose "name" matches
  # exactly (the trailing quote in the pattern stops "<asset>.sha256" from
  # matching "<asset>"), then take that object's first "url" field.
  printf '%s' "$REL_JSON" \
    | tr -d '\n\r' \
    | tr '{' '\n' \
    | grep "\"name\":[[:space:]]*\"$1\"" \
    | grep -o "\"url\":[[:space:]]*\"[^\"]*\"" \
    | head -1 \
    | sed "s/.*:[[:space:]]*\"\\([^\"]*\\)\".*/\\1/"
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

sha256_of() {
  # $1 = file. Print its SHA-256, preferring sha256sum then shasum.
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

# Fetch the published checksum up front (best-effort) — it's both how we
# verify a fresh download and how we decide a cached tarball is still good.
SUM_URL="$(asset_api_url "${ASSET}.sha256")"
SUM_FILE=""
if [ -n "$SUM_URL" ] && dl_asset "$SUM_URL" "${TMP_DIR}/${ASSET}.sha256" 2>/dev/null; then
  SUM_FILE="${TMP_DIR}/${ASSET}.sha256"
fi

# Returns 0 when $1 matches the published checksum, or when none was
# published (nothing to verify against).
checksum_ok() {
  [ -n "$SUM_FILE" ] || return 0
  [ "$(awk '{print $1}' "$SUM_FILE")" = "$(sha256_of "$1")" ]
}

# Cache the release tarball under CACHE_DIR keyed by its (version- and
# platform-specific) asset name, so re-running after a failed install reuses
# the download instead of fetching it again.
CACHED_ASSET="${CACHE_DIR}/${ASSET}"

if [ "$USE_CACHE" -eq 1 ] && [ -f "$CACHED_ASSET" ] && checksum_ok "$CACHED_ASSET"; then
  printf '  Using cached %s\n' "$(bold "$ASSET")"
  ASSET_FILE="$CACHED_ASSET"
else
  printf '  Downloading %s...\n' "$(bold "$ASSET")"
  if ! dl_asset "$ASSET_URL" "${TMP_DIR}/${ASSET}"; then
    err "failed to download asset ${ASSET}"
    info "If the repo is private, set GITHUB_TOKEN to a token with 'repo' read scope."
    exit 1
  fi
  # Checksum is best-effort: verify when the release publishes one.
  if [ -n "$SUM_FILE" ]; then
    printf '  Verifying checksum...\n'
    if ! checksum_ok "${TMP_DIR}/${ASSET}"; then
      err "checksum mismatch for ${ASSET}"
      info "expected: $(awk '{print $1}' "$SUM_FILE")"
      info "actual:   $(sha256_of "${TMP_DIR}/${ASSET}")"
      exit 1
    fi
  else
    info "No .sha256 published for this release — skipping checksum verification."
  fi
  ASSET_FILE="${TMP_DIR}/${ASSET}"
  # Save the verified tarball to the cache for next time (best-effort; a
  # read-only or full cache dir must never fail the install).
  if [ "$USE_CACHE" -eq 1 ] && mkdir -p "$CACHE_DIR" 2>/dev/null; then
    cp "$ASSET_FILE" "$CACHED_ASSET" 2>/dev/null || true
  fi
fi

printf '  Unpacking to %s...\n' "$(bold "$INSTALL_DIR")"
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR"
# Resolve to an absolute path so the launcher we generate below keeps
# working no matter which directory `vibe` is invoked from.
INSTALL_DIR="$(cd "$INSTALL_DIR" && pwd)"
tar -xzf "$ASSET_FILE" -C "$INSTALL_DIR"

CLI_ENTRY="${INSTALL_DIR}/cli.js"
if [ ! -f "$CLI_ENTRY" ]; then
  err "release tarball did not contain cli.js at ${CLI_ENTRY}"
  exit 1
fi

# The bundled Node runs everything from here on — the installer below, the
# `vibe` launcher, and (via process.execPath) the web app and migrations.
NODE_BIN="${INSTALL_DIR}/runtime/bin/node"
if [ ! -x "$NODE_BIN" ]; then
  err "release tarball did not contain a bundled Node at ${NODE_BIN}"
  info "Re-run install.sh; the release for ${OS}-${ARCH} must ship runtime/bin/node."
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
# Run under the bundled Node so the CLI never depends on the user's \`node\`.
exec "${NODE_BIN}" "${CLI_ENTRY}" "\$@"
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
  export VIBE_CLI_NAME="${NODE_BIN} ${CLI_ENTRY}"
fi

printf '\n  %s\n\n' "$(bold "Running vibe-agent install...")"
exec "$NODE_BIN" "$CLI_ENTRY" install ${PASSTHROUGH[@]+"${PASSTHROUGH[@]}"}
