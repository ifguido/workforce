#!/usr/bin/env bash
# Approve the pending OpenClaw pairing request of ONE known Workforce device,
# using the official CLI (`openclaw devices list/approve`). It refuses to approve
# anything whose deviceId does not match the identity file you point it at, so an
# unrelated pending request on the Gateway is never approved by accident.
#
# Usage: ./scripts/approve-device.sh <path-to-device/identity.json | deviceId>
#   host dev/smoke:   ./scripts/approve-device.sh data/smoke/device/identity.json
#   compose app:      ./scripts/approve-device.sh workforce   (reads it from the container)
set -euo pipefail
cd "$(dirname "$0")/.."
target="${1:?usage: approve-device.sh <identity.json|deviceId|workforce>}"

if [[ "$target" == "workforce" ]]; then
  device_id="$(docker compose exec -T workforce node -e 'console.log(JSON.parse(require("fs").readFileSync("/data/device/identity.json","utf8")).deviceId)')"
elif [[ -f "$target" ]]; then
  device_id="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["deviceId"])' "$target")"
else
  device_id="$target"
fi
[[ "$device_id" =~ ^[a-f0-9]{64}$ ]] || { echo "invalid deviceId" >&2; exit 1; }

pending_json="$(docker compose run -T --rm openclaw-cli devices list --json 2>/dev/null)"
request_id="$(printf '%s' "$pending_json" | python3 -I -c '
import json, sys
raw = sys.stdin.read(); data = json.loads(raw[raw.find("{"):])
dev = sys.argv[1]
reqs = [p for p in data.get("pending", []) if p.get("deviceId") == dev]
if not reqs: sys.exit(3)
r = reqs[-1]
# Only operator role from the Workforce backend client is acceptable.
if r.get("role") != "operator" or r.get("clientId") != "gateway-client" or r.get("clientMode") != "backend":
    print("unexpected request shape", file=sys.stderr); sys.exit(4)
allowed = {"operator.read", "operator.write", "operator.admin"}
if not set(r.get("scopes", [])) <= allowed:
    print("unexpected scopes requested: %s" % r.get("scopes"), file=sys.stderr); sys.exit(4)
print(r["requestId"])
' "$device_id")" || { rc=$?; [[ $rc == 3 ]] && echo "no pending request for device ${device_id:0:12}…" >&2; exit $rc; }

echo "approving request ${request_id} for device ${device_id:0:12}… (operator.read/write/admin)"
docker compose run -T --rm openclaw-cli devices approve "$request_id" --json >/dev/null
echo "approved"
