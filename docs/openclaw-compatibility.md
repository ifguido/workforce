# OpenClaw compatibility record (Gate C0)

Verified 2026-12-27 against a **running** Gateway on this machine (macOS arm64, Docker Desktop 24.0.6, Compose 2.22).
Evidence: `evidence/smoke-*.json` (redacted summaries); full redacted payloads in `evidence/raw/` (gitignored).

## Pinned versions

| Component | Version | Pin |
| --- | --- | --- |
| Gateway image | OpenClaw 2026.12.21 (commit 65b513a) | `ghcr.io/openclaw/openclaw:2026.12.21@sha256:38464f4e1e145342bb937df81968ef6883ecd02e8db7acb71a1cbf0c00a4d791` (multi-arch index: linux/amd64 + linux/arm64; only arm64 executed) |
| Node client | `@openclaw/gateway-client` 2026.12.21 | exact pin in package.json + pnpm-lock.yaml |
| Protocol package | `@openclaw/gateway-protocol` 2026.12.21 | exact pin; `protocol.schema.json` from the same tarball |
| Wire protocol | 4 | `minProtocol = maxProtocol = PROTOCOL_VERSION` |
| Docs | bundled in the image at `/app/docs` | read from the exact release, not the live site |

**Deviation from docs:** `docs/gateway/clients.md` names `2026.8.1` as the "verified stable" client pin. We pin the
client/protocol packages to the **same release as the Gateway (2026.12.21)** so that every method in the Gateway's
schema is typed. Compatibility is proven by the smoke test below, not assumed. Re-run `pnpm smoke:openclaw` on any upgrade.

## Transport and auth (verified)

- Workforce → Gateway over `ws://` on a **private bridge network with a fixed IP** (`10.247.57.10`). The official client
  accepts plaintext `ws://` to private IPs by default; we do **not** use the `OPENCLAW_ALLOW_INSECURE_PRIVATE_WS=1` break-glass.
  The Gateway publishes no host port in `compose.yaml`.
- Shared bootstrap secret `OPENCLAW_GATEWAY_TOKEN` (env SecretRef) + Ed25519 device identity (host-owned, `0600`).
  `deviceId = sha256(raw 32-byte public key)` hex — matches `dist/infra/device-identity.js` in the image.
- First connect returns `NOT_PAIRED / PAIRING_REQUIRED` with a `requestId`. Approved with the official CLI
  (`openclaw devices approve <requestId>`) via `scripts/approve-device.sh`, which approves only the request whose
  `deviceId` matches our identity file and only `operator.read/write/admin`.
- `hello-ok`: server `2026.12.21`, protocol 4, role `operator`, scopes `operator.read`, `operator.write`, `operator.admin`, 596 methods advertised.

## Method matrix

| Workforce operation | Method | Scope (schema) | Verified result |
| --- | --- | --- | --- |
| Inventory | `agents.list` | read | `{defaultId, mainKey, scope, agents[{id,name,…}]}`; `main` always present |
| Hire | `agents.create {name, agentId}` | **admin** | returns `{ok, agentId, name, workspace:"/home/node/.openclaw/workspace/<id>"}` |
| Edit | `agents.update` | **admin** | schema: `{agentId, name?, model?, …}` (used by adapter) |
| Archive/delete | `agents.delete {agentId, deleteFiles}` | **admin** | files moved to trash; ID pruned from agentToAgent lists |
| Instructions | `agents.files.get/set` `AGENTS.md` | get: read / set: **admin** | `hash` SHA-256; `expectedHash` mismatch → `INVALID_REQUEST` `details.type:"agent_file_conflict"` + `currentHash` (PASS) |
| Model readiness | `models.list {view:"configured"}` | read | empty `models[]` before auth; after Codex OAuth: `openai/gpt-6-astra`, `agentRuntime.id:"openclaw"` |
| Session bootstrap | `sessions.create {key, agentId}` | dynamic | needed before `tools.effective` on a new agent (`unknown session key` otherwise) |
| Effective tools | `tools.effective {agentId, sessionKey}` | read | with our policy: only `session_status`, `sessions_send` (+ `core`/`presence` groups) (PASS) |
| Chat | `chat.send {sessionKey, agentId, message, idempotencyKey}` | write | `{runId, status:"started"}`; replay with same key → same `runId`, `status:"in_flight"` (PASS, no duplicate run) |
| History | `chat.history {sessionKey, agentId, limit}` | read | `messages[]` + `sessionInfo.hasActiveRun/activeRunIds`; used to detect completion |
| Abort | `chat.abort {sessionKey, runId?}` | write | schema-verified; not exercised live yet |
| Jobs | `cron.add` | **admin** | required: `name, schedule, sessionTarget, wakeMode, payload`; returns job with `state.nextRunAtMs` (PASS) |
| Jobs | `cron.list {includeDisabled}` | read | `jobs[]` with `schedule{kind,expr,tz}`, `enabled`, `state.nextRunAtMs` (PASS) |
| Run now | `cron.run {id, mode:"force"}` | **admin** | `{ok, enqueued, runId:"cron-request.<uuid>"}` immediately — **not completion** |
| Run history | `cron.runs {id, runId, scope:"job"}` | read | entry `{runId, status:"ok", summary, sessionKey:"agent:<id>:cron:<job>:run:<uuid>", durationMs, usage?, model, provider}` (PASS) |
| Pause/edit | `cron.update {id, patch}` | **admin** | schema-verified (patch.enabled, schedule, payload.message) |
| Remove | `cron.remove {id}` | **admin** | PASS (cleanup) |
| Config | `config.get` / `config.patch {raw, baseHash, replacePaths}` | read / **admin** | arrays are replaced; `replacePaths` required to shrink lists |
| Billing route / readiness | `models.authStatus {}` | read | `providers[].profiles[] {profileId, type: "oauth"\|"api_key"\|"token", status}`; Workforce maps type → `subscription`/`api` (emails in profile ids are redacted in evidence) |
| Not advertised | `sessions.resolve` | — | in schema but **absent from hello-ok.features.methods** in this build; not used |

Because hire/instructions/jobs/run-now need `operator.admin`, the Workforce server holds an admin-scoped connection.
It is never exposed to the browser and only a closed, typed set of methods is callable (no generic `/api/rpc`).
Chat text beginning with `/` is rejected by the API, so admin slash commands (`/config set …`) cannot ride on `chat.send`.

## Delegation (verified live)

Config (managed by Workforce, applied with `config.patch`):
`tools.agentToAgent.allow = ["main", <every employee>]` (never empty: empty means *all*),
`tools.sessions.visibility = "agent"`, `agents.entries.<id>.tools.agentToAgent.send = [<allowed colleague ids>]` (send-only).

- Alpha (`send:[beta]`) called `sessions_send` → Beta ran its **own** turn in `agent:spike-beta:main`; reply returned inline
  with `status:"ok"`; Beta's transcript holds the inter-session turn and the attributable answer. (PASS)
- Beta (`send:[]`) → Alpha: tool result `status:"forbidden"`, "Agent-to-agent messaging denied by the requester agent
  tools.agentToAgent.send allowlist"; nothing reached Alpha's history. (PASS)
- With Code Mode off, the model reaches `sessions_send` through Tool Search (`dispatch_action`); policy still applies.

## Security findings during the spike

1. **Code Mode engaged by default.** Absent `tools.codeMode` behaves as `"auto"`; `openai/gpt-6-astra` is a "preferred"
   model, so turns ran with Code Mode's `exec` + Node executor, which `docs/tools/code-mode/executors.md` calls
   "trusted host execution, not a security boundary". Fixed: `tools.codeMode.enabled: false` in `ops/openclaw/policy.json5`.
   Re-verified: no `exec` tool calls in delegation or shell-request turns.
2. **Re-applying a policy file can clobber managed allowlists** (arrays replace). Fixed: static policy no longer contains
   `agentToAgent.allow`/`send`; those are seeded once (`delegation.initial.json5`) and then owned by Workforce.
3. Host port 18789 is used by a **personal** OpenClaw install on this machine. The dev override publishes our Gateway on
   `127.0.0.1:28789` only; nothing ever connects to the personal Gateway.

## Provider route used for live tests

ChatGPT/Codex **subscription** via the official device-code OAuth (`openclaw models auth login --agent main --provider openai --device-code`),
stored in the Gateway's shared auth store (all agents without their own profile inherit it). Model pinned to
`openai/gpt-6-astra` with `agentRuntime.id: "openclaw"` (embedded OpenClaw runtime, internal Codex-auth transport) so
OpenClaw tool policy stays authoritative. Billing route shown in the UI as `subscription`. Not a commercial default:
API keys remain the base route for distribution (MASTER_PLAN §11.2).

## Shapes discovered while building the app (2026.12.21, verified live)

- **`agents.create` seeds an `AGENTS.md`** template (~685 bytes, "Red Lines"). Workforce inserts its managed block
  (`<!-- workforce:managed:start/end -->`) and preserves the rest.
- **chat.history run linkage.** Assistant rows carry `__openclaw.runId`. User rows carry `idempotencyKey: "<runId>:user"`.
  The runId equals the `idempotencyKey` sent to `chat.send`. Reasoning arrives as `content[].type: "thinking"` and is never shown.
- **Tool Search wrapping.** The model calls `dispatch_action {id: "sessions_send", args}` (after `tool_describe`). The
  actual call and its result follow as a `role: "custom", customType: "openclaw.nested-tool.v1"` row containing
  `toolCall` + `toolResult` blocks. Workforce records the nested row and hides the wrappers. `exec` is never hidden.
- **Inbound delegation on the target side.** The row has `provenance: {kind: "inter_session", sourceSessionKey, sourceTool: "sessions_send"}` and
  `senderSession.agentId`.
- **Concurrent duplicate `chat.send`** (same idempotency key, in flight) returns `UNAVAILABLE` "Chat input is being
  admitted; retry the same request". A sequential replay returns the same `runId` with `status: "in_flight"`. Retrying is safe.
- **`cron.runs` entry.** Fields: `{ts, jobId, jobName, action:"finished", status:"ok"|"error"|"skipped", completionStatus, runId, runAtMs,
  durationMs, nextRunAtMs, model, provider, usage{input_tokens,output_tokens,total_tokens}, delivered, deliveryStatus,
  sessionId, sessionKey}`. Notes:
  - Manual runs use `runId: "cron-request.<uuid>"`; scheduled runs use `runId: "cron:<jobId>:<ms>:cron-slot-v1.<b64>"`.
  - There is no `result.outcome` for plain agentTurn jobs, so Workforce shows "outcome: not reported".
  - Run history outlives `cron.remove`.
- **Cron tool policy.** Without `payload.toolsAllow`, a run uses the owner session's current tool policy (docs:
  automation/cron-jobs/payloads.md "Tool policy"), so global and agent denies apply. `cron.list` shows `toolsAllow: ["*"]`
  for such jobs. Workforce sets `delivery: {mode: "none"}`.
- **Auth failures on connect** pause reconnects with `detailCode: "AUTH_TOKEN_MISMATCH"` (`AUTH_*`), and pairing with
  `PAIRING_REQUIRED` + `requestId`. The official client does not resume a paused connection by itself; Workforce
  restarts it (rate-limited) after approval or when the operator presses Reconnect.
- **`config.get`** returns `{hash, config, …}`. `hash` is the `baseHash` precondition for `config.patch`.
- **Code Mode.** `config get tools.codeMode` is "unset" by default, which the runtime treats as `"auto"`.

## Re-verification commands

```bash
OPENCLAW_GATEWAY_URL=ws://127.0.0.1:28789 pnpm smoke:openclaw --phase=infra   # contract (creates+removes spike agents)
OPENCLAW_GATEWAY_URL=ws://127.0.0.1:28789 pnpm smoke:openclaw --phase=live    # model calls: chat, cron run, delegation, negatives
pnpm tsx scripts/inspect-runtime.ts                                            # read-only evidence dump from the Gateway
./scripts/doctor.sh
```
