#!/usr/bin/env bash
# Workforce bootstrap — reproducible first install (MASTER_PLAN.md §10.3).
# Order: prerequisites → .env with CSPRNG token → official non-interactive
# onboarding (pre-start, one-off container) → security policy → start Gateway.
# Never prints secrets. Idempotent: re-running keeps existing .env and config.
set -euo pipefail
cd "$(dirname "$0")/.."

OPENCLAW_PINNED_IMAGE="ghcr.io/openclaw/openclaw:2026.12.21@sha256:38464f4e1e145342bb937df81968ef6883ecd02e8db7acb71a1cbf0c00a4d791"

log() { printf '[bootstrap] %s\n' "$*"; }
die() { printf '[bootstrap] ERROR: %s\n' "$*" >&2; exit 1; }

# 1. Prerequisites
command -v docker >/dev/null || die "Docker is not installed."
docker info >/dev/null 2>&1 || die "Docker daemon is not running."
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required."
command -v openssl >/dev/null || die "openssl is required to generate the Gateway token."
log "docker $(docker version --format '{{.Server.Version}}') / $(docker compose version --short) / arch $(uname -m)"
if command -v lsof >/dev/null && lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  log "WARNING: host port 3000 is already in use; the Workforce UI will not be able to bind it."
fi

# Host time zone for recurring jobs (IANA name), UTC when it cannot be read.
host_tz() {
  local z=""
  if [[ -L /etc/localtime ]]; then z="$(readlink /etc/localtime | sed -E 's#.*/zoneinfo/##')"; fi
  [[ -z "$z" && -f /etc/timezone ]] && z="$(cat /etc/timezone)"
  [[ "$z" =~ ^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$ ]] && echo "$z" || echo "UTC"
}

# 2. .env with restricted permissions (never printed)
umask 077
if [[ ! -f .env ]]; then
  token="$(openssl rand -hex 32)"
  {
    echo "OPENCLAW_IMAGE=${OPENCLAW_PINNED_IMAGE}"
    echo "OPENCLAW_GATEWAY_TOKEN=${token}"
    echo "WORKFORCE_IMAGE=workforce:local"
    echo "TZ=${TZ_OVERRIDE:-$(host_tz)}"
  } > .env
  unset token
  chmod 600 .env
  log "created .env (chmod 600) with a fresh Gateway token"
else
  log ".env exists; keeping it"
fi
if [[ ! -f .env.provider ]]; then
  : > .env.provider
  chmod 600 .env.provider
  log "created empty .env.provider (chmod 600)"
fi

log "pulling pinned OpenClaw image"
docker compose pull -q openclaw-gateway

run_oneoff() {
  # One-off Gateway-image container with the CLI entrypoint and the same volumes;
  # no dependency on a running Gateway (avoids the CLI/Gateway bootstrap cycle).
  docker compose run -T --rm --no-deps --entrypoint node "$@"
}

# 3. Official onboarding, only if there is no config yet
if run_oneoff openclaw-gateway -e 'process.exit(require("fs").existsSync("/home/node/.openclaw/openclaw.json")?0:1)' 2>/dev/null; then
  log "OpenClaw config already present; skipping onboarding"
else
  fresh_install=1
  log "running official non-interactive onboarding (no provider yet; add one with scripts/connect-provider.sh)"
  run_oneoff openclaw-gateway dist/index.js onboard \
    --non-interactive --accept-risk --skip-health --mode local \
    --auth-choice skip \
    --gateway-auth token --gateway-token-ref-env OPENCLAW_GATEWAY_TOKEN \
    --gateway-bind lan \
    --skip-channels --skip-skills --skip-search --skip-hooks --skip-ui \
    --no-install-daemon --suppress-gateway-token-output >/dev/null
fi

# 4. Security policy (deny-by-default tools, directed delegation)
log "applying security policy ops/openclaw/policy.json5"
docker compose run -T --rm --no-deps --entrypoint node \
  -v "$(pwd)/ops/openclaw/policy.json5:/tmp/policy.json5:ro" \
  openclaw-gateway dist/index.js config patch --file /tmp/policy.json5 >/dev/null
if [[ "${fresh_install:-0}" == 1 ]]; then
  log "seeding directed-delegation allowlist (ops/openclaw/delegation.initial.json5)"
  docker compose run -T --rm --no-deps --entrypoint node \
    -v "$(pwd)/ops/openclaw/delegation.initial.json5:/tmp/delegation.json5:ro" \
    openclaw-gateway dist/index.js config patch --file /tmp/delegation.json5 >/dev/null
fi
# Computer access is opt-in (scripts/enable-computer-access.sh). policy.json5 just reset
# the tool arrays, so re-apply it when it was enabled.
if grep -qE '^WORKFORCE_COMPUTER_ACCESS=1$' .env 2>/dev/null; then
  log "re-applying computer access (ops/openclaw/computer-access.json5)"
  docker compose run -T --rm --no-deps --entrypoint node \
    -v "$(pwd)/ops/openclaw/computer-access.json5:/tmp/computer-access.json5:ro" \
    openclaw-gateway dist/index.js config patch --file /tmp/computer-access.json5 >/dev/null
fi
run_oneoff openclaw-gateway dist/index.js config validate >/dev/null || die "OpenClaw config failed validation"

# 5. Start the Gateway and wait for health
log "starting Gateway"
docker compose up -d openclaw-gateway
for _ in $(seq 1 60); do
  state="$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q openclaw-gateway)" 2>/dev/null || true)"
  [[ "$state" == "healthy" ]] && break
  sleep 2
done
[[ "${state:-}" == "healthy" ]] || die "Gateway did not become healthy (state=${state:-unknown}). See: docker compose logs openclaw-gateway"
log "Gateway healthy. Next: ./scripts/connect-provider.sh, then docker compose up -d, then ./scripts/approve-workforce-device.sh"
