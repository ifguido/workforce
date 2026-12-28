#!/usr/bin/env bash
# Connect a Telegram bot to the Chief of Staff (opt-in). Idempotent.
#
# The bot token never passes through this script, the chat or shell history. Store it first, in
# your own terminal (paste the token, Enter, then Ctrl-D):
#   docker compose exec -T openclaw-gateway sh -c 'umask 077 && cat > /home/node/.openclaw/telegram-bot-token'
#
# Then:  ./scripts/connect-telegram.sh [agentId]        (default: alfred)
#
# What it configures (official OpenClaw channel config, hot reload, no Gateway restart):
#  - channels.telegram: tokenFile, dmPolicy "pairing" (first DM gets a code you approve),
#    groupPolicy "disabled" (the bot never answers in groups)
#  - bindings: the default Telegram account belongs to the coordinator agent
# DMs use the agent's main session (session.dmScope default "main"): Telegram and the app chat are
# the same conversation. After approving your pairing code, lock it to your user id:
#   ./scripts/connect-telegram.sh --lock <your numeric Telegram user id>
set -euo pipefail
cd "$(dirname "$0")/.."
TOKEN_FILE=/home/node/.openclaw/telegram-bot-token
gw() { docker compose exec -T openclaw-gateway "$@" </dev/null; }

if [[ "${1:-}" == "--lock" ]]; then
  uid="${2:?usage: connect-telegram.sh --lock <numeric telegram user id>}"
  [[ "$uid" =~ ^[0-9]{4,15}$ ]] || { echo "not a numeric Telegram user id" >&2; exit 1; }
  gw openclaw config set --batch-json "[{\"path\":\"channels.telegram.allowFrom\",\"value\":[\"$uid\"]},{\"path\":\"channels.telegram.dmPolicy\",\"value\":\"allowlist\"}]" >/dev/null
  gw openclaw config validate >/dev/null
  echo "Telegram locked: only user $uid can message the bot."
  exit 0
fi

agent="${1:-alfred}"
[[ "$agent" =~ ^[a-z0-9][a-z0-9-]{0,63}$ ]] || { echo "invalid agent id" >&2; exit 1; }
gw sh -c "test -f $TOKEN_FILE && test ! -L $TOKEN_FILE && test -s $TOKEN_FILE" \
  || { echo "No token file yet. Store the token first (see the top of this script)." >&2; exit 2; }
gw sh -c "chmod 600 $TOKEN_FILE"
gw openclaw agents list --json | python3 -I -c '
import json, sys
raw = sys.stdin.read(); d = json.loads(raw[raw.find("["):] if raw.lstrip().startswith("[") else raw[raw.find("{"):])
agents = d if isinstance(d, list) else d.get("agents", [])
sys.exit(0 if any(a.get("id") == sys.argv[1] for a in agents) else 3)
' "$agent" || { echo "agent $agent does not exist" >&2; exit 3; }

# One batch, so the channel never runs without its owner binding.
gw openclaw config set --batch-json "[{\"path\":\"channels.telegram\",\"value\":{\"enabled\":true,\"tokenFile\":\"$TOKEN_FILE\",\"dmPolicy\":\"pairing\",\"groupPolicy\":\"disabled\"}},{\"path\":\"bindings\",\"value\":[{\"agentId\":\"$agent\",\"match\":{\"channel\":\"telegram\",\"accountId\":\"default\"}}]}]" >/dev/null
gw openclaw config validate >/dev/null
echo "Telegram connected to $agent. Waiting for the channel…"
sleep 8
gw openclaw channels status --probe 2>&1 | grep -iE "telegram" | head -5 || true
echo
echo "Now send any message to your bot in Telegram, then list the pairing request with:"
echo "  docker compose exec openclaw-gateway openclaw pairing list telegram"
