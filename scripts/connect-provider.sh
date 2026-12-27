#!/usr/bin/env bash
# Connect an AI provider to the Workforce Gateway through OpenClaw's OFFICIAL auth
# commands. The credential never passes through Workforce, is never printed, and is
# stored by OpenClaw in its own auth store (claw_state volume) or as an env ref.
#
#   anthropic-token  Claude subscription via `claude setup-token` (Pro/Max/Team plan).
#                    Usage counts against your Claude plan's limits (see
#                    docs/providers/anthropic.md "Billing and claude -p").
#                    Copy the sk-ant-oat01-… token, then:  ./scripts/connect-provider.sh anthropic-token
#                    (reads the macOS clipboard with pbpaste, or stdin if not a TTY)
#   anthropic-api    Anthropic API key (pay-as-you-go). Put ANTHROPIC_API_KEY=… in .env.provider first.
#   openrouter-api   OpenRouter API key. Put OPENROUTER_API_KEY=… in .env.provider first.
#   openai-oauth     ChatGPT/Codex subscription via OpenClaw's official device-code login
#                    (interactive: open the printed URL, enter the code). Usage counts against
#                    your ChatGPT plan. Pins openai/gpt-6-astra on OpenClaw's embedded runtime
#                    (ops/openclaw/model.openai-subscription.json5) so tool policy stays authoritative.
#
# After any provider change the Workforce tool policy is re-applied (onboarding must never
# widen tools). Billing route is shown in Workforce Settings from the Gateway's auth profile type.
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:?usage: connect-provider.sh anthropic-token|anthropic-api|openrouter-api|openai-oauth}"

oneoff() { docker compose run -T --rm --no-deps --entrypoint node openclaw-gateway dist/index.js "$@"; }

case "$mode" in
  anthropic-token)
    if [[ -t 0 ]]; then
      command -v pbpaste >/dev/null || { echo "pbpaste not found; pipe the token on stdin instead" >&2; exit 1; }
      token="$(pbpaste)"
    else
      token="$(cat)"
    fi
    token="${token//[$'\t\r\n ']/}"
    [[ "$token" == sk-ant-oat01-* ]] || { echo "clipboard/stdin does not contain a Claude setup-token (expected prefix sk-ant-oat01-). Nothing was changed." >&2; exit 1; }
    echo "stopping Gateway (paste-token requires it stopped, per docs/cli/models.md)"
    docker compose stop openclaw-gateway >/dev/null
    printf '%s\n' "$token" | oneoff models auth paste-token --provider anthropic >/dev/null
    unset token
    echo "token stored by OpenClaw (profile anthropic:manual)"
    ;;
  anthropic-api|openrouter-api)
    var=$([[ "$mode" == anthropic-api ]] && echo ANTHROPIC_API_KEY || echo OPENROUTER_API_KEY)
    choice=$([[ "$mode" == anthropic-api ]] && echo anthropic-api-key || echo openrouter-api-key)
    grep -q "^${var}=." .env.provider 2>/dev/null || { echo "${var} is not set in .env.provider" >&2; exit 1; }
    docker compose stop openclaw-gateway >/dev/null
    oneoff onboard --non-interactive --accept-risk --skip-health --mode local \
      --auth-choice "$choice" --secret-input-mode ref \
      --gateway-auth token --gateway-token-ref-env OPENCLAW_GATEWAY_TOKEN --gateway-bind lan \
      --skip-channels --skip-skills --skip-search --skip-hooks --skip-ui --no-install-daemon \
      --suppress-gateway-token-output >/dev/null
    echo "provider configured as env SecretRef (${var}); value not stored in openclaw.json"
    ;;
  openai-oauth)
    echo "stopping Gateway (models auth requires it stopped, per docs/cli/models.md)"
    docker compose stop openclaw-gateway >/dev/null
    # Interactive on purpose (no -T): OpenClaw prints the verification URL and a one-time code.
    docker compose run --rm --no-deps --entrypoint node openclaw-gateway dist/index.js \
      models auth login --agent main --provider openai --device-code
    docker compose run -T --rm --no-deps --entrypoint node \
      -v "$(pwd)/ops/openclaw/model.openai-subscription.json5:/tmp/model.json5:ro" \
      openclaw-gateway dist/index.js config patch --file /tmp/model.json5 >/dev/null
    echo "OpenAI OAuth profile stored by OpenClaw; default model pinned"
    ;;
  *) echo "unknown mode $mode" >&2; exit 1 ;;
esac

echo "re-applying Workforce tool policy (ops/openclaw/policy.json5)"
docker compose run -T --rm --no-deps --entrypoint node \
  -v "$(pwd)/ops/openclaw/policy.json5:/tmp/policy.json5:ro" \
  openclaw-gateway dist/index.js config patch --file /tmp/policy.json5 >/dev/null

echo "starting Gateway"
docker compose up -d openclaw-gateway >/dev/null
echo "models visible to the Gateway:"
for _ in $(seq 1 30); do
  out="$(docker compose run -T --rm openclaw-cli models list --json 2>/dev/null || true)"
  [[ -n "$out" ]] && break
  sleep 2
done
printf '%s' "$out" | python3 -I -c '
import json,sys
t=sys.stdin.read(); i=t.find("{"); j=t.find("[")
start=min([x for x in (i,j) if x>=0], default=-1)
d=json.loads(t[start:]) if start>=0 else {}
models=d.get("models", d) if isinstance(d, dict) else d
print("\n".join(sorted({(m.get("key") or m.get("id") or str(m)) for m in models})[:20]) or "(none)")
'
