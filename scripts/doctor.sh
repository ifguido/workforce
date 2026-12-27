#!/usr/bin/env bash
# Read-only diagnostics. Prints facts, never secrets. Exit code 1 if a hard check fails.
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0
ok()   { printf '  [ok]   %s\n' "$*"; }
bad()  { printf '  [FAIL] %s\n' "$*"; fail=1; }
info() { printf '  [info] %s\n' "$*"; }

echo "Workforce doctor"
command -v docker >/dev/null && ok "docker $(docker version --format '{{.Server.Version}}' 2>/dev/null)" || bad "docker not found"
docker compose version >/dev/null 2>&1 && ok "$(docker compose version --short 2>/dev/null | sed 's/^/compose /')" || bad "docker compose missing"
[[ -f .env ]] && ok ".env present (mode $(stat -f %Lp .env 2>/dev/null || stat -c %a .env))" || bad ".env missing: run ./scripts/bootstrap.sh"
grep -q '^OPENCLAW_GATEWAY_TOKEN=.\{32,\}' .env 2>/dev/null && ok "Gateway token set (value not shown)" || bad "OPENCLAW_GATEWAY_TOKEN missing/short"
grep -q '^OPENCLAW_IMAGE=.*@sha256:' .env 2>/dev/null && ok "OpenClaw image pinned by digest" || bad "OpenClaw image not pinned by digest"
docker compose config --quiet 2>/dev/null && ok "compose config valid" || bad "compose config invalid"

echo "Exposure"
gw_ports=$(docker compose -f compose.yaml config --format json 2>/dev/null | python3 -I -c 'import json,sys; d=json.load(sys.stdin); print(len(d["services"]["openclaw-gateway"].get("ports",[])))')
[[ "$gw_ports" == 0 ]] && ok "Gateway publishes no host ports (production compose)" || bad "Gateway publishes ports"
app_bind=$(docker compose -f compose.yaml config --format json 2>/dev/null | python3 -I -c 'import json,sys; d=json.load(sys.stdin); print(",".join(p.get("host_ip","0.0.0.0") for p in d["services"]["workforce"].get("ports",[])))')
[[ "$app_bind" == 127.0.0.1 ]] && ok "UI bound to 127.0.0.1 only" || bad "UI bind: $app_bind"
docker compose config 2>/dev/null | grep -q docker.sock && bad "docker.sock is mounted" || ok "docker.sock not mounted"

echo "Services"
for s in openclaw-gateway workforce; do
  st=$(docker inspect -f '{{.State.Health.Status}}' "workforce-$s-1" 2>/dev/null || echo "not running")
  [[ "$st" == healthy ]] && ok "$s healthy" || bad "$s: $st"
done

echo "OpenClaw policy (from the Gateway)"
pol=$(docker compose run -T --rm openclaw-cli config get tools --json 2>/dev/null | python3 -I -c '
import json,sys
t=sys.stdin.read(); d=json.loads(t[t.find("{"):])
print(d.get("profile"), (d.get("codeMode") or {}).get("enabled"), (d.get("elevated") or {}).get("enabled"), (d.get("sessions") or {}).get("visibility"), len((d.get("agentToAgent") or {}).get("allow") or []))' 2>/dev/null)
read -r profile code elevated vis allow <<<"$pol"
[[ "$profile" == minimal ]] && ok "tools.profile=minimal" || bad "tools.profile=$profile"
[[ "$code" == False ]] && ok "Code Mode disabled" || bad "Code Mode not disabled ($code)"
[[ "$elevated" == False ]] && ok "elevated exec disabled" || bad "elevated=$elevated"
[[ "$vis" == agent ]] && ok "session visibility=agent" || bad "session visibility=$vis"
[[ "${allow:-0}" -ge 1 ]] && ok "agentToAgent.allow is an explicit list ($allow entries)" || bad "agentToAgent.allow empty (means ALL agents)"

echo "Pairing"
docker compose run -T --rm openclaw-cli devices list --json 2>/dev/null | python3 -I -c '
import json,sys
t=sys.stdin.read(); d=json.loads(t[t.find("{"):])
p=d.get("pending") or []
print("  [info] pending pairing requests:", len(p))' || info "could not list devices"
exit $fail
