# Installation

Tested on macOS 26 (arm64) with Docker Desktop (Engine 24.0.6, Compose 2.22). Commands are run from the repo root.

## 1. Prerequisites

- Docker with Compose v2, `openssl`, `python3`.
- Port `127.0.0.1:3000` free.
- An AI provider account of your own. Workforce never asks for provider passwords.

## 2. Gateway bootstrap (tested)

```bash
./scripts/bootstrap.sh
```

What it does:

1. Writes `.env` with `umask 077`: the pinned `OPENCLAW_IMAGE@sha256`, plus a CSPRNG `OPENCLAW_GATEWAY_TOKEN` that is never printed.
2. Creates an empty `.env.provider` (0600).
3. Pulls the pinned image.
4. Runs OpenClaw's official non-interactive onboarding in a one-off container, with no dependencies, before any service starts:
   ```
   node dist/index.js onboard --non-interactive --accept-risk --skip-health --mode local --auth-choice skip \
     --gateway-auth token --gateway-token-ref-env OPENCLAW_GATEWAY_TOKEN --gateway-bind lan --skip-channels \
     --skip-skills --skip-search --skip-hooks --skip-ui --no-install-daemon --suppress-gateway-token-output
   ```
   `--gateway-bind lan` binds inside the container's private network only; Compose publishes no Gateway port.
5. Applies `ops/openclaw/policy.json5` with `config patch --file`, then seeds `ops/openclaw/delegation.initial.json5` on a fresh install, then runs `config validate`.
6. Starts `openclaw-gateway` and waits until it is healthy.

## 3. Connect a provider (tested: `openai-oauth`)

```bash
./scripts/connect-provider.sh openai-oauth     # ChatGPT/Codex plan, official device-code login (interactive)
./scripts/connect-provider.sh anthropic-api    # ANTHROPIC_API_KEY=… in .env.provider first (env SecretRef)
./scripts/connect-provider.sh openrouter-api   # OPENROUTER_API_KEY=… in .env.provider first
./scripts/connect-provider.sh anthropic-token  # Claude plan setup-token from the clipboard
```

- The Gateway is stopped while auth changes, as the OpenClaw docs require.
- The tool policy is re-applied afterwards.
- Workforce Settings shows the billing route (`api` or `subscription`) from the Gateway's auth profile type, and whether the default model is ready.
- Subscription use counts against your plan and is subject to the provider's terms.

## 4. Start the app and pair it

```bash
docker compose up -d --build workforce
./scripts/approve-device.sh workforce
```

- The app has its own Ed25519 device identity in the `app_data` volume.
- On first connect, the Gateway answers `PAIRING_REQUIRED`, and the UI shows that state.
- `approve-device.sh` reads the identity from the container and approves only the pending request whose `deviceId` matches. It accepts only role `operator`, client `gateway-client`/`backend`, and scopes within read/write/admin.
- Then press **Reconnect** in Settings, or wait up to 10 s.

## 5. First login

Open http://127.0.0.1:3000. On first start:

1. The app writes a one-time setup token to `/data/setup-token` (0600).
2. Read it with `docker compose exec workforce cat /data/setup-token`.
3. Choose a password of 12 or more characters. The token file is deleted.

## 6. Optional: computer access

`./scripts/enable-computer-access.sh` lets employees run shell commands on this computer, as your user and
without prompts, with their `exec` tool. Use it when you want them to read a repo, search code or run git, as if
they had your terminal. Needs Node.js 24.

What the script does (idempotent):

1. Installs the pinned OpenClaw (`openclaw@2026.12.21`) into its own profile, `~/.openclaw-workforce`. It never
   touches `~/.openclaw`. Auto-update is turned off.
2. Pairs it with the Gateway as a node host named "This Mac", advertising only `system.run`,
   `system.run.prepare`, `system.which` and `system.execApprovals.get`. It approves exactly the request that
   node printed, and refuses a broader command surface.
3. Installs it as a login service (LaunchAgent `ai.openclaw.node.workforce` on macOS). The service reconnects
   with its own device credential; the Gateway token is not stored.
4. Publishes the Gateway on `127.0.0.1:28789` if it is not already (`compose.computer.yaml`).
5. Applies `ops/openclaw/computer-access.json5`: employees get `exec`, pinned to that node. Process, code
   execution, file tools and everything else stay denied, and `exec` cannot target the Gateway host.
6. Sets `WORKFORCE_COMPUTER_ACCESS=1` in `.env`, so `bootstrap.sh` re-applies it.

Workforce notices within a minute and rewrites every employee's instructions. Settings → Computer access shows
whether the computer is connected, and each command and its output appear in the conversation where it ran.

Turn it off with `./scripts/disable-computer-access.sh`: it restores the default policy, revokes the node
pairing and removes the service.

## Operations

- **Diagnostics:** `./scripts/doctor.sh`. It is read-only and never prints secrets.
- **Restart:** `docker compose restart`. Everything persists in named volumes: `claw_state`, `claw_workspace` and `claw_auth` for OpenClaw, and `app_data` for Workforce.
- **Logs:** `docker compose logs -f workforce openclaw-gateway`. They are redacted by the app, and tokens are never logged.
- **Upgrade OpenClaw:**
  1. Change `OPENCLAW_IMAGE` to a new pinned digest.
  2. Re-run `pnpm smoke:openclaw --phase=infra` against it.
  3. Update `docs/openclaw-compatibility.md`.
  4. Keep the previous digest so you can roll back. A tested rollback procedure is pending (A11).
- **Teardown:**
  - `docker compose down` keeps the data.
  - `docker compose down -v` irreversibly deletes all agents, history, jobs and provider auth.

## Development profile

- `compose.dev.yaml`, enabled through `COMPOSE_FILE` in `.env`, publishes the Gateway on `127.0.0.1:28789`. This lets `pnpm dev` and the smoke and e2e tools reach it from the host.
- Remove that override for a production-like setup.
- `pnpm dev` uses `data/app` (gitignored) as its data directory and needs its own pairing: `./scripts/approve-device.sh data/app/device/identity.json`.
