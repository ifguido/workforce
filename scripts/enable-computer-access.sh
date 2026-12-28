#!/usr/bin/env bash
# Computer access for a Docker install: lets employees run shell commands on THIS
# computer, as your user, without prompts (like a terminal you hand them).
#
# How: an OpenClaw node host runs natively here under its own profile
# (~/.openclaw-workforce, never ~/.openclaw), pairs with the Workforce Gateway, and
# advertises only the command-execution surface. The Gateway pins every employee's
# `exec` tool to that node (ops/openclaw/computer-access.json5). The Gateway
# container itself, which holds your provider credentials, still cannot run commands.
#
# Usage: ./scripts/enable-computer-access.sh        (idempotent)
# Undo:  ./scripts/disable-computer-access.sh
# Needs: the Workforce stack running (./scripts/bootstrap.sh), Node.js 24, npx.
set -euo pipefail
cd "$(dirname "$0")/.."

PIN="2026.12.21"
PROFILE="workforce"
NODE_NAME="This Mac"
COMMANDS="system.run,system.run.prepare,system.which,system.execApprovals.get"
ALLOWED_RE='^(system\.run|system\.run\.prepare|system\.which|system\.execApprovals\.get)$'
PORT="${WORKFORCE_GATEWAY_HOST_PORT:-28789}"

log() { printf '\033[1m[computer-access]\033[0m %s\n' "$*"; }
die() { printf '\033[31m[computer-access] %s\033[0m\n' "$*" >&2; exit 1; }

[[ -f .env ]] || die "no .env here: run ./scripts/bootstrap.sh first"
gw() { docker compose exec -T openclaw-gateway openclaw "$@" </dev/null; }
env_get() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
env_set() {
  local k="$1" v="$2"
  if grep -qE "^$k=" .env; then sed -i.bak -E "s#^$k=.*#$k=$v#" .env && rm -f .env.bak; else printf '%s=%s\n' "$k" "$v" >> .env; fi
}

# --- Node.js 24 ------------------------------------------------------------
major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if [[ "$(major)" -lt 24 && -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  source "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null
  nvm use 24 >/dev/null 2>&1 || true
fi
[[ "$(major)" -ge 24 ]] || die "Node.js 24 is required for the node host (https://nodejs.org). Found: $(node -v 2>/dev/null || echo none)"
oc() { OPENCLAW_NO_AUTO_UPDATE=1 npx -y "openclaw@$PIN" --profile "$PROFILE" "$@"; }

# --- Gateway reachable on host loopback --------------------------------------
compose_files="$(env_get COMPOSE_FILE)"
if ! docker compose config 2>/dev/null | grep -qE "published: \"?$PORT\"?"; then
  log "publishing the Gateway on 127.0.0.1:$PORT (compose.computer.yaml)"
  env_set COMPOSE_FILE "${compose_files:-compose.yaml}:compose.computer.yaml"
  docker compose up -d openclaw-gateway >/dev/null
fi
docker compose ps --status running --services | grep -qx openclaw-gateway || die "the Gateway is not running: docker compose up -d openclaw-gateway"

# --- Node host profile (pinned, no self-update) ------------------------------
log "preparing the node host (openclaw@$PIN, profile $PROFILE)"
oc --version >/dev/null
oc config set nodeHost.autoUpdate.enabled false >/dev/null

connected() {
  gw nodes list --json 2>/dev/null | python3 -c '
import json, sys
d = json.load(sys.stdin)
sys.exit(0 if any(n.get("displayName") == sys.argv[1] and n.get("connected") for n in d.get("paired", [])) else 1)' "$NODE_NAME"
}

paired_here() { oc node status 2>/dev/null | grep -qiE "installed|running|loaded"; }

if paired_here && connected; then
  log "node host already installed and connected"
else
  # First connection: the shared Gateway token authenticates the pairing request only.
  # After approval the node uses its own device credential; the token is not saved.
  log "pairing the node host with the Gateway"
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"; [[ -n "${pid:-}" ]] && kill "$pid" 2>/dev/null || true' EXIT
  OPENCLAW_GATEWAY_TOKEN="$(env_get OPENCLAW_GATEWAY_TOKEN)" OPENCLAW_NO_AUTO_UPDATE=1 \
    npx -y "openclaw@$PIN" --profile "$PROFILE" node run --host 127.0.0.1 --port "$PORT" \
    --display-name "$NODE_NAME" --commands "$COMMANDS" >"$tmp/node.log" 2>&1 &
  pid=$!

  # 1) device pairing: approve exactly the requestId this node printed.
  for _ in $(seq 1 60); do
    grep -q "gateway connected" "$tmp/node.log" && break
    req="$(grep -oE 'pairing required[^)]*requestId: [0-9a-f-]+' "$tmp/node.log" | tail -1 | grep -oE '[0-9a-f-]{36}' || true)"
    if [[ -n "$req" ]]; then
      gw devices list --json | python3 -c '
import json, sys
d = json.load(sys.stdin)
r = next((x for x in d.get("pending", []) if x.get("requestId") == sys.argv[1]), None)
ok = r and r.get("clientId") == "node-host" and r.get("role") == "node" and not r.get("scopes") and r.get("displayName") == sys.argv[2]
sys.exit(0 if ok else 1)' "$req" "$NODE_NAME" || die "pending request $req does not look like this node host; not approving"
      gw devices approve "$req" >/dev/null
      log "device approved"
      sleep 3
    fi
    sleep 2
  done
  grep -q "gateway connected" "$tmp/node.log" || die "node host did not connect; see $tmp/node.log"

  # 2) command surface: approve only if it is exactly the execution subset.
  for _ in $(seq 1 30); do
    nreq="$(grep -oE 'nodes approve [0-9a-f-]{36}' "$tmp/node.log" | tail -1 | awk '{print $3}' || true)"
    if [[ -n "$nreq" ]]; then
      gw nodes pending --json | python3 -c '
import json, re, sys
d = json.load(sys.stdin)
r = next((x for x in d if x.get("requestId") == sys.argv[1]), None)
ok = r and r.get("displayName") == sys.argv[2] and r.get("commands") and all(re.match(sys.argv[3], c) for c in r["commands"])
sys.exit(0 if ok else 1)' "$nreq" "$NODE_NAME" "$ALLOWED_RE" || die "node $nreq asks for more than command execution; not approving"
      gw nodes approve "$nreq" >/dev/null
      log "command surface approved: ${COMMANDS//,/, }"
      break
    fi
    connected && break
    sleep 2
  done
  kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; pid=""

  # 3) login service (LaunchAgent / systemd user unit), reconnects with its device credential.
  log "installing the node host as a login service"
  oc node install --force --host 127.0.0.1 --port "$PORT" --display-name "$NODE_NAME" --commands "$COMMANDS" >/dev/null
  oc node start >/dev/null 2>&1 || oc node restart >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do connected && break; sleep 2; done
  connected || die "the node service did not reconnect; check: npx openclaw@$PIN --profile $PROFILE node status"
fi

# --- Gateway policy ------------------------------------------------------------
log "applying ops/openclaw/computer-access.json5"
docker compose cp ops/openclaw/computer-access.json5 openclaw-gateway:/tmp/computer-access.json5 >/dev/null
gw config patch --file /tmp/computer-access.json5 >/dev/null
gw config validate >/dev/null || die "OpenClaw config failed validation"
env_set WORKFORCE_COMPUTER_ACCESS 1

log "done. Employees can now run commands on this computer as $(whoami)."
log "Workforce rewrites their instructions within a minute. Undo with ./scripts/disable-computer-access.sh"
