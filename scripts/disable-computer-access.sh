#!/usr/bin/env bash
# Turns computer access off: employees lose `exec`, the node host service is removed
# from this computer and its pairing is revoked on the Gateway. Idempotent.
set -euo pipefail
cd "$(dirname "$0")/.."

PIN="2026.12.21"
PROFILE="workforce"
NODE_NAME="This Mac"

log() { printf '\033[1m[computer-access]\033[0m %s\n' "$*"; }
gw() { docker compose exec -T openclaw-gateway openclaw "$@" </dev/null; }

log "restoring the default tool policy (ops/openclaw/policy.json5)"
docker compose cp ops/openclaw/policy.json5 openclaw-gateway:/tmp/policy.json5 >/dev/null
gw config patch --file /tmp/policy.json5 >/dev/null
gw config validate >/dev/null

log "revoking the node pairing"
for id in $(gw nodes list --json 2>/dev/null | python3 -c '
import json, sys
d = json.load(sys.stdin)
print(" ".join(n["nodeId"] for n in d.get("paired", []) if n.get("displayName") == sys.argv[1]))' "$NODE_NAME"); do
  gw devices remove "$id" >/dev/null && log "removed $id"
done

if command -v npx >/dev/null 2>&1; then
  log "removing the node host service"
  OPENCLAW_NO_AUTO_UPDATE=1 npx -y "openclaw@$PIN" --profile "$PROFILE" node uninstall >/dev/null 2>&1 || true
fi

if grep -qE '^WORKFORCE_COMPUTER_ACCESS=' .env 2>/dev/null; then
  sed -i.bak -E 's#^WORKFORCE_COMPUTER_ACCESS=.*#WORKFORCE_COMPUTER_ACCESS=0#' .env && rm -f .env.bak
fi
log "done. The node profile stays in ~/.openclaw-$PROFILE; delete it if you no longer need it."
