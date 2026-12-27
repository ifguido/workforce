#!/usr/bin/env bash
# Workforce installer for Linux and macOS with Docker.
#
#   curl -fsSL https://raw.githubusercontent.com/ifguido/workforce/main/install.sh | bash
#
# What it does, in order (nothing else):
#   1. checks for docker (Compose v2), git, openssl and python3;
#   2. clones https://github.com/ifguido/workforce into ~/workforce (or updates it);
#   3. runs scripts/bootstrap.sh: pinned OpenClaw image, a fresh Gateway token in .env
#      (owner-only, never printed), official non-interactive onboarding, Workforce's
#      tool policy, Gateway start;
#   4. builds and starts the Workforce app on 127.0.0.1:3000;
#   5. approves ONLY the Workforce app's own pairing request on the Gateway.
# It never asks for an AI key or password: you add your provider inside the app.
# Change the folder with WORKFORCE_DIR=/path. Remove everything later with
#   cd ~/workforce && docker compose down -v
set -euo pipefail

REPO_URL="${WORKFORCE_REPO:-https://github.com/ifguido/workforce.git}"
DIR="${WORKFORCE_DIR:-$HOME/workforce}"
say() { printf '\033[1m[workforce]\033[0m %s\n' "$*"; }
die() { printf '[workforce] ERROR: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null || die "Docker is required: https://docs.docker.com/get-docker/"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required (docker compose)."
docker info >/dev/null 2>&1 || die "Docker is installed but not running. Start it and run this again."
for c in git openssl python3; do command -v "$c" >/dev/null || die "$c is required."; done

if [[ -d "$DIR/.git" ]]; then
  say "updating $DIR"
  git -C "$DIR" pull --ff-only
elif [[ -e "$DIR" ]]; then
  die "$DIR exists and is not a Workforce checkout. Set WORKFORCE_DIR to another folder."
else
  say "downloading Workforce into $DIR"
  git clone --depth 1 "$REPO_URL" "$DIR"
fi
cd "$DIR"

say "setting up the OpenClaw Gateway (first run pulls about 1 GB)"
./scripts/bootstrap.sh

say "building and starting the Workforce app"
docker compose up -d --build workforce

say "waiting for the app to start"
for _ in $(seq 1 90); do
  if docker compose exec -T workforce test -f /data/device/identity.json 2>/dev/null; then break; fi
  sleep 2
done
docker compose exec -T workforce test -f /data/device/identity.json 2>/dev/null || die "the app did not start; see: docker compose logs workforce"

say "pairing the app with the Gateway"
paired=0
for _ in $(seq 1 30); do
  if ./scripts/approve-device.sh workforce >/dev/null 2>&1; then paired=1; break; fi
  sleep 2
done
[[ $paired == 1 ]] && say "paired" || say "no pairing request yet; if the app shows 'waiting for approval', run: cd $DIR && ./scripts/approve-device.sh workforce"

cat <<DONE

  Workforce is running at  http://127.0.0.1:3000

  First visit asks for a one-time setup token. Read it with:
    cd $DIR && docker compose exec workforce cat /data/setup-token

  Then choose a password, design your company and connect your AI provider.
  Stop:    cd $DIR && docker compose stop
  Remove:  cd $DIR && docker compose down -v   (deletes all employees and history)

DONE
