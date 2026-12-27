#!/usr/bin/env bash
# Builds the Workforce desktop app for the current platform:
#   1. build the root app (pnpm build -> .next/standalone)
#   2. stage standalone + static + migrations (+ the two OpenClaw policy files)
#   3. stage the official Node.js binary (SHA-256 verified)
#   4. stage the pinned openclaw npm package with that Node.js
#   5. package with electron-builder (macOS arm64 dmg / Windows x64 NSIS)
#
# Usage: desktop/scripts/build.sh [--skip-root-build]
# Requires: Node 24.24.0 (nvm use 24.24.0), pnpm 10 with the root deps installed
# (`pnpm install --frozen-lockfile` at the repo root), and `npm ci` in desktop/.
set -euo pipefail
# electron-builder copies the openclaw dependency tree (tens of thousands of files)
# with many files open at once; CI macOS runners default to 256 and fail with EMFILE.
ulimit -n 524288 2>/dev/null || ulimit -n 65536 2>/dev/null || ulimit -n 10240 2>/dev/null || true
echo "open-file limit: $(ulimit -n)"
cd "$(dirname "$0")/.."
desktop_dir="$(pwd)"
repo_root="$(cd .. && pwd)"

skip_root_build=0
for arg in "$@"; do
  case "$arg" in
    --skip-root-build) skip_root_build=1 ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

log() { printf '[build] %s\n' "$*"; }

node_version="$(node -p 'process.versions.node')"
[[ "$node_version" == 24.* ]] || { echo "[build] Node 24 is required (found $node_version); run: nvm use 24.24.0" >&2; exit 1; }
platform="$(node -p 'process.platform')"
arch="$(node -p 'process.arch')"
case "$platform/$arch" in
  darwin/arm64) eb_args=(--mac dmg --arm64) ;;
  win32/x64) eb_args=(--win nsis --x64) ;;
  *) echo "[build] unsupported build host $platform/$arch (supported: darwin/arm64, win32/x64)" >&2; exit 1 ;;
esac

if [[ "$skip_root_build" == 0 ]]; then
  log "1/5 building the root app (pnpm build)"
  NEXT_TELEMETRY_DISABLED=1 pnpm -C "$repo_root" build
fi

log "2/5 staging the Workforce standalone server"
node scripts/stage-workforce.mjs

log "3/5 staging Node.js (official archive, SHA-256 verified)"
node_dist="$(node scripts/fetch-node.mjs)"

log "4/5 staging the openclaw runtime with the bundled Node.js"
node scripts/stage-openclaw.mjs --node-dist "$node_dist"

log "5/5 packaging with electron-builder (${eb_args[*]})"
CSC_IDENTITY_AUTO_DISCOVERY=false npx --no-install electron-builder "${eb_args[@]}" --publish never

log "artifacts:"
ls -la "$desktop_dir/dist" | grep -Ei '\.(dmg|exe)$' || true
