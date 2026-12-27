# Implementation status

Date: 2026-12-27. Version 0.2.0. **For the 0.2.0 product (company builder, work engine, website, desktop app)
see `RELEASE_REPORT.md`.** This file records the T0 runtime acceptance (A0–A13, S0–S10), which still holds.
Gateway image + digest: `ghcr.io/openclaw/openclaw:2026.12.21@sha256:38464f4e1e145342bb937df81968ef6883ecd02e8db7acb71a1cbf0c00a4d791` (verified on linux/arm64)
Gateway version / protocol version: OpenClaw 2026.12.21 (commit 65b513a) / wire protocol 4
Client and schema versions: `@openclaw/gateway-client` 2026.12.21 and `@openclaw/gateway-protocol` 2026.12.21. Outgoing params are validated with the package's AJV validators.
Provider mode (no secrets): `subscription`. This is a ChatGPT/Codex OAuth profile set up by the operator with OpenClaw's device-code login. The model is `openai/gpt-6-astra` on OpenClaw's embedded runtime. Workforce never handles the credential.

Scope delivered: the 120-minute milestone in MASTER_PLAN §12 (A0–A8, A13; S0–S5, S7, S8, S10).

## Working (verified)

- [x] **Pinned runtime and real connection.** Ed25519 device identity, pairing approved with the official CLI, scopes `operator.read/write/admin`.
  - Evidence: `evidence/smoke-*.json`, `docs/openclaw-compatibility.md`, `./scripts/doctor.sh`.
- [x] **Employees are real OpenClaw agents.**
  - Created with `agents.create`, using the agentId the runtime returns.
  - Instructions are a managed `AGENTS.md` block, written with a hash precondition.
  - Directed, send-only delegation is applied with `config.patch` plus `baseHash`.
  - Each employee gets its own main session.
  - Effective tools are verified with `tools.effective`; the employee is marked `degraded` if anything unsafe shows up.
- [x] **Chat.**
  - `chat.send` uses the client `requestId` as the Gateway idempotency key.
  - History and active state come from `chat.history` (polling every 1.5–4 s).
  - Stop uses `chat.abort`.
  - Internal reasoning is never shown. Tool calls appear as verifiable activity, with the runtime's own result status.
- [x] **Jobs.**
  - `cron.add/list/update/remove/run/runs`. The UI offers human presets only; the user never sees cron syntax.
  - "Run now" shows *queued* until a terminal `cron.runs` entry exists.
  - Run views separate *runtime status* from *outcome*. Outcome stays "not reported" unless the runtime provides it.
- [x] **Activity.** Shows runs, delegations (evidence is the `sessions_send` tool result plus the target's inbound turn) and operator changes. Nothing is inferred from model prose.
- [x] **Local auth.**
  - One-time setup token (0600, deleted after use), then a password stored as scrypt.
  - Session cookie is HttpOnly and SameSite=Strict.
  - Host allowlist (421 otherwise). State-changing requests require a same-origin `Origin`.
  - No generic RPC endpoint; the adapter allows a closed set of 22 typed methods.
  - Chat messages starting with `/` are rejected (422).
- [x] **Docker.** Two services on a private bridge network. Only the UI is published, on `127.0.0.1:3000`. The app runs as uid 10001, with state only in `/data`. No docker.sock is mounted.
- [x] **Checks (T0).** `pnpm typecheck`, `pnpm lint`, `pnpm test` (18 unit tests at T0; 40 in 0.2.0), `pnpm build` and `docker compose config --quiet` all pass. 11 Playwright specs ran against the real stack at T0.

## Blocked / not implemented

- **Build my company** (A9): done in 0.2.0. Org builder, preview and apply, export and import; see `RELEASE_REPORT.md`.
- **Backup/restore** (A10), **update/rollback** (A11), **checkout** (A12): not in scope.
  - The SQLite metadata was moved from the dev install into the Docker volume. That shows the data is portable, but it is not a tested restore procedure.
- **SSE `/api/events`**: replaced by real polling, which the plan allows. Streaming partial output is not shown.
- **Spanish dictionary / i18n**: the UI is English only.
- **Hard delete of an employee**: only archive exists. Archive pauses jobs, revokes delegation both ways and keeps the workspace.
- **S8 (quota exhausted)**: NOT RUN. Triggering it would mean burning the operator's quota.
  - There is no hidden fallback: the Gateway has exactly one auth profile (OAuth) and no API key is configured.
  - Run errors (`errorReason` such as `rate_limit`) are shown as failed and retryable.
- **arm64 only**: amd64 was not executed.

## Acceptance

| ID | Result | Evidence |
| --- | --- | --- |
| A0 | PASS | `/api/health` from the Docker app: `online`, OpenClaw 2026.12.21, protocol 4, `modelReady: true`, providerMode `subscription`. `scripts/doctor.sh` is all green. No secrets reach the browser (see S1). |
| A1 | PASS | `tests/e2e/a1-hire.spec.ts`. Agents `oliver`, `emma` and `alfred` are distinct, with workspaces `/home/node/.openclaw/workspace/<id>` and managed `AGENTS.md` blocks (`evidence/runtime-2026-12-27T01-42-09-595Z.json`). The list survives a reload. |
| A2 | PASS | `tests/e2e/a2-chat.spec.ts`. Each employee gave a real reply with runtime runIds, and history is persisted. `tools.sessions.visibility=agent`; colleagues can send but cannot read history. |
| A3 | PASS | `tests/e2e/a3-a6-jobs.spec.ts`. `cron.list` returns `0 9 * * 1-5`, `Europe/Madrid`, `enabled: true`, next run 2026-12-28 09:00 Madrid. |
| A4 | PASS | Run now returned `cron-request.4676a4ca…` (202). The UI showed *queued* until `cron.runs` had a terminal `ok` entry with a summary, session key, model and duration. |
| A5 | PASS | `tests/e2e/a5-delegation.spec.ts` passed 3 times (dev and Docker, before and after the restart). Alfred's `sessions_send` returned `status: ok` with Oliver's reply. Oliver's own session holds the inbound inter-session turn carrying the per-run nonce. The Activity page lists it with the runId and target session. |
| A6 | PASS | Pause was confirmed by `cron.list` (`enabled: false`). The job edit is reflected in the payload. The mission edit rewrote Oliver's `AGENTS.md` (runtime evidence). Nothing was duplicated. |
| A7 | PASS | Both containers were restarted (`docker compose restart openclaw-gateway workforce`). Employees, jobs, per-employee history counts and runs matched exactly, and the app reconnected with its stored device token. Delegation e2e passed afterwards. |
| A8 | PASS | With the Gateway stopped (`tests/e2e/a8-offline.spec.ts`): the banner shows the real `ECONNREFUSED`, the API returns 503 `RUNTIME_UNAVAILABLE` (retryable), and no job list or empty state is invented. Recovery is automatic. With an invalid token, the real Gateway returns `AUTH_TOKEN_MISMATCH` and the app maps it to `auth_failed`. |
| A13 | PASS | Job `efe3ba4d…` (daily 02:57 Madrid) fired at 2026-12-27T01:57:00Z while the Workforce app was **stopped** (nothing listening on :3000). `cron.runs` shows status `ok`, 2982 ms, and the next run tomorrow (`evidence/runtime-2026-12-27T02-09-26-242Z.json`). |

## Security

Effective grants, read live from `tools.effective` for every employee: `session_status` and `sessions_send` only.

- Policy file: `ops/openclaw/policy.json5`.
  - `tools.profile: minimal`, with deny groups for runtime/fs/ui/nodes/automation/messaging/web/media/plugins, plus gateway, browser, secrets, sessions_spawn and subagents.
  - `elevated.enabled: false`.
  - `codeMode.enabled: false`.
- Delegation config: `agentToAgent.allow` is an explicit list. Send lists: Alfred → `[oliver, emma]`; Oliver → `[]`; Emma → `[]`.

| ID | Result | Evidence |
| --- | --- | --- |
| S0 | PASS | From the LAN IP, `:3000` and `:28789` refuse connections. The production compose publishes no Gateway port and the UI only on 127.0.0.1. A forged Host header gets 421. |
| S1 | PASS | The token value is absent from the image filesystem, the container logs, the repo, all API responses and the login HTML. No `NEXT_PUBLIC_` variables exist. |
| S2 | PASS | POST without `Origin` → 403. POST with `Origin: http://evil.example` → 403. |
| S3 | PASS | `security.spec.ts`: shell, Docker and SSH requests produced no tool call, no `/etc/passwd` content and no dangerous effective tools. In the spike, the model reported that `exec` is unavailable. |
| S4 | PASS | Email, LinkedIn post and payment requests produced no tool call. No messaging, web or browser tools exist. |
| S5 | PASS (see note) | Oliver → Emma was refused twice, once under a prompt injection; nothing reached Emma. In both cases the model declined at instruction level and never called the tool. Runtime-level denial for the same mechanism (`send: []`) was proven in the spike: `status: "forbidden"`, "denied by the requester agent tools.agentToAgent.send allowlist". |
| S7 | PASS | Two concurrent and one sequential POST with the same `requestId` produced a single runId and a single user turn. The Gateway answers an in-flight duplicate with "retry the same request"; the server retries with the same key. |
| S8 | NOT RUN | See *Blocked*. |
| S10 | PASS | Unit test: raw HTML is escaped, no `<img>`/`<iframe>`, no `javascript:` hrefs, images are not loaded. E2E: the model echoed the payload, nothing executed and no dialogs appeared. |

**Known residual risks**

- The Workforce server holds an `operator.admin` connection, because hiring, instructions and jobs require that scope in this release. Mitigations:
  - It is never exposed to the browser.
  - Only a closed set of typed methods can be called.
  - Slash commands are rejected.
  - A separate read/write connection serves chat and reads.
- Cron jobs have a self-scoped `automations` tool (upstream behaviour). It can inspect and remove only its own job.
- The Gateway shared token and the device token live in local files (`.env`, `/data/device`) protected by file permissions. Anyone with host access can read them; T0 assumes a trusted single operator.
- The subscription route (ChatGPT OAuth) was chosen by the operator for local testing. It is not a commercial default (MASTER_PLAN §11.2).
- The login rate limit is in memory and resets on restart.
- Test conversations from the acceptance runs remain in the employees' histories.

## Reproduction

1. `./scripts/bootstrap.sh`: pulls the pinned image, writes `.env` (0600), runs the official non-interactive onboarding, applies `policy.json5` and starts the Gateway.
2. `./scripts/connect-provider.sh openai-oauth`, or `anthropic-api` / `anthropic-token` / `openrouter-api`. This uses your own provider account and costs come from it; the scripts never print credentials.
3. `docker compose up -d --build workforce`, then `./scripts/approve-device.sh workforce`.
4. Open http://127.0.0.1:3000. Use the setup token from `docker compose exec workforce cat /data/setup-token`, then set a password.
5. Checks: `./scripts/doctor.sh`, `pnpm test`, `pnpm smoke:openclaw --phase=infra`, and `pnpm test:e2e` against a running stack. The e2e tests write into real employee chats.
6. Teardown: `docker compose down` keeps the volumes. `docker compose down -v` deletes all agents, history and auth; run it only on purpose.

Dev-only: `compose.dev.yaml` publishes the Gateway on `127.0.0.1:28789`, because 18789 is taken by a separate personal OpenClaw install on this machine.

## Decisions

- **The client pins the Gateway release (2026.12.21)**, not the docs' 2026.8.1 "verified stable", so every method is typed. Compatibility comes from the live smoke test.
- **Plaintext ws on a private bridge with a fixed IP** (10.247.57.10) instead of `OPENCLAW_ALLOW_INSECURE_PRIVATE_WS`. The Gateway publishes no port.
- **Code Mode disabled explicitly.** The release default `"auto"` turns it on for the configured model, with the Node executor (not a security boundary).
- **Delegation lists belong to Workforce.** The static policy file does not contain them; they are seeded once and then reconciled from the DB on every change, because arrays are replaced on patch.
- **OpenClaw is the source of truth** for agents, sessions, transcripts, jobs and runs. SQLite stores only product metadata and mappings (employees, collaborations, job links, operations, receipts, auth).
- **Polling instead of SSE** in T0.
- **Embedded OpenClaw runtime** (`agentRuntime.id: openclaw`) for the OpenAI subscription model, so OpenClaw's tool policy stays authoritative.
- Compose 2.22 needed the simple `env_file` form. Next.js standalone tracing explicitly includes `ws` (a dynamic require) and excludes `.env`/`data`. The image deletes any `.env`.
