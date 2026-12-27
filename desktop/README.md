# Workforce desktop

One-click desktop app for Workforce. **No Docker.** Electron is only a shell and process
supervisor. It runs a bundled, official **Node.js 24.24.0** binary, which runs:

1. the official npm package **`openclaw@2026.12.21`** as the Gateway, natively on loopback;
2. the Workforce Next.js standalone server (`.next/standalone/server.js` from `pnpm build`).

The window then loads `http://127.0.0.1:<port>`.

| Platform | Artifact | Status |
| --- | --- | --- |
| macOS arm64 | `dist/Workforce-<version>-mac-arm64.dmg` | Built and smoke-tested locally |
| Windows x64 | `dist/Workforce-Setup-<version>-win-x64.exe` (NSIS) | CI only. **Not tested.** |

## What happens at startup

All state lives under the app's `userData` directory:
`~/Library/Application Support/Workforce` on macOS, `%APPDATA%\Workforce` on Windows.

1. **Prepare.** Directories are created with mode 0700. On the first start the Gateway
   token is generated with `crypto.randomBytes(32)` and stored as hex in `secrets/gateway-token`
   (mode 0600). Free loopback ports are chosen: Gateway from 38789, app from 31000. The ports
   used last time are preferred.
2. **Provision OpenClaw** with the official CLI, as `scripts/bootstrap.sh` does in Docker:
   - First run only: `openclaw onboard --non-interactive --accept-risk --skip-health --mode local --auth-choice skip --gateway-auth token --gateway-token-ref-env OPENCLAW_GATEWAY_TOKEN --gateway-bind loopback --gateway-port <p> --skip-channels --skip-skills --skip-search --skip-hooks --skip-ui --no-install-daemon --suppress-gateway-token-output`.
   - Every start: `config patch --file policy.json5`.
   - Once: `config patch --file delegation.initial.json5`, recorded in `openclaw/delegation-seeded.json`.
   - Then `config validate`.
3. **Gateway.** `openclaw gateway run --bind loopback --port <p>` runs as a supervised child with the
   embedding preset: `OPENCLAW_DISABLE_BONJOUR=1`, `OPENCLAW_NO_RESPAWN=1`, `OPENCLAW_SKIP_CHANNELS=1`,
   `OPENCLAW_EXEC_SHELL_SNAPSHOT=0` and `OPENCLAW_SUPERVISOR_MODE=external`. It also gets a **stdin
   lifeline** (`OPENCLAW_GATEWAY_HOST_LIFELINE=stdin`). The app waits for `GET /startupz` →
   `status: "started"`.
4. **Workforce server.** It starts under `runtime/app-launcher.cjs`, which has the same kind of stdin
   lifeline. It gets `PORT`, `HOSTNAME=127.0.0.1`, `OPENCLAW_GATEWAY_URL`, `OPENCLAW_GATEWAY_TOKEN`,
   `WORKFORCE_DATA_DIR=<userData>/app`, `WORKFORCE_ALLOWED_HOSTS` and `NODE_ENV=production`.
   Migrations are read from `<appdir>/migrations`.
5. **Pairing** is the native equivalent of `scripts/approve-device.sh`:
   - It waits for `<WORKFORCE_DATA_DIR>/device/identity.json`.
   - It approves only a pending request whose `deviceId` matches that file, for role `operator`,
     client `gateway-client`/`backend` and scopes within read/write/admin.
   - With OpenClaw 2026.12.21 natively on loopback, the backend is authorized by the shared token
     and no request appears, so this usually ends as `not-required`.
6. **Supervision.**
   - Crashed children are restarted with backoff, at most 4 times in 10 minutes.
   - Gateway exit code 78 triggers one `openclaw doctor --fix` and one retry.
   - Quitting closes the lifelines, then sends SIGTERM, then SIGKILL (Windows: `taskkill /T /F`).
   - If the shell itself is killed, the lifelines take the children down.
   - Logs are in `userData/logs`: `main`, `openclaw-cli`, `openclaw-gateway` and `workforce`,
     all 0600. Known secrets and secret-shaped strings are redacted.

Children never inherit the desktop environment: it is rebuilt from an allowlist. `HOME`,
`OPENCLAW_HOME`, `OPENCLAW_STATE_DIR`, `OPENCLAW_CONFIG_PATH` and `OPENCLAW_WORKSPACE_DIR` point
into userData. `OPENCLAW_GATEWAY_PORT` is always set, because the environment overrides
`gateway.port` in the config. As a result the runtime never sees `~/.openclaw`, port 18789,
the user's shell API keys or `NODE_OPTIONS`.

## Renderer API

The preload is sandboxed and context-isolated. It exposes:

```ts
window.workforceDesktop = { version: string, platform: string, getSetupToken(): Promise<string | null> }
```

`getSetupToken()` returns the content of `<WORKFORCE_DATA_DIR>/setup-token` while it exists,
and `null` once setup has consumed it. The main process answers only the app window on the
local app origin.

Window security:

- `contextIsolation`, `sandbox`, no `nodeIntegration`, no `<webview>`.
- Navigation is pinned to the app origin; `http(s)` links open in the default browser.
- All permissions are denied except clipboard writes.
- Single-instance lock.
- Electron fuses: no `RunAsNode`, no `NODE_OPTIONS`, no inspect flags, asar integrity, app only
  from the asar.
- Cookie encryption (the `EnableCookieEncryption` fuse) is **off** on purpose. With an ad-hoc
  signature, macOS binds the "Workforce Safe Storage" Keychain item to the exact code hash, so
  every update raises a blocking Keychain prompt and the app hangs until it is answered. This
  was observed. The cookies stay in the 0700 userData directory. Turn the fuse back on once builds
  are Developer ID signed.

## Test overrides

| Variable | Effect |
| --- | --- |
| `WORKFORCE_DESKTOP_USER_DATA` | Use this directory as userData. |
| `WORKFORCE_DESKTOP_GATEWAY_PORT` | Use exactly this Gateway port. Startup fails if it is busy. |
| `WORKFORCE_DESKTOP_APP_PORT` | Use exactly this app port. Startup fails if it is busy. |
| `WORKFORCE_DESKTOP_DEVTOOLS=1` | Allow DevTools in a packaged build. |

## Build

Requirements:

- macOS on Apple Silicon (or Windows x64 in CI).
- Node 24.24.0: `source ~/.nvm/nvm.sh && nvm use 24.24.0`.
- pnpm 10.

```bash
pnpm install --frozen-lockfile        # repo root
cd desktop && npm ci && npm test
npm run build:mac                     # = scripts/build.sh
```

`scripts/build.sh` runs five steps:

1. `pnpm -C .. build`.
2. `stage-workforce.mjs`: standalone + static + migrations + the two policy files.
3. `fetch-node.mjs`: the official archive, SHA-256 checked against `SHASUMS256.txt` *and* against
   hashes pinned in the script.
4. `stage-openclaw.mjs`: `npm ci --omit=dev --ignore-scripts` from `runtime/package-lock.json`,
   using the bundled Node and its npm. openclaw's own `preinstall`/`postinstall` then run
   explicitly, so no lifecycle work is left for the read-only bundle.
5. electron-builder.

Pass `--skip-root-build` to skip step 1. Outputs are kept out of git: `dist/`,
`resources/runtime/` and `.cache/`.

Smoke test the packaged app. It needs an isolated userData, ports 38789/3100 and no provider:

```bash
node scripts/smoke-mac.mjs --app dist/mac-arm64/Workforce.app --work /tmp/workforce-smoke
```

CI: `.github/workflows/desktop.yml` runs on `workflow_dispatch` and on `v*` tags. It builds
on `macos-14` and `windows-latest`, runs the smoke test on macOS and uploads the artifacts.
On tags it attaches them to a **draft** release.

## Signing, Gatekeeper, SmartScreen

- **macOS:** the app is **ad-hoc signed** (`identity: "-"`) and **not notarized**. Notarization
  requires an Apple Developer ID certificate, which is not available. Gatekeeper blocks the
  first launch of a downloaded copy:
  - **macOS 14 and earlier:** right-click (Control-click) `Workforce.app` → **Open** → **Open**.
  - **macOS 15 and later:** the right-click bypass is gone. Open the app once, then go to
    **System Settings → Privacy & Security → Open Anyway**.
  - Alternatively, remove the quarantine flag yourself:
    `xattr -dr com.apple.quarantine /Applications/Workforce.app`.

  The bundled `node` binary keeps its official Node.js Foundation signature.
- **Windows:** the installer and app are **not Authenticode-signed**. SmartScreen shows
  "Windows protected your PC"; choose **More info → Run anyway**. The Windows build is produced
  by CI only and has **not been run or tested**.
