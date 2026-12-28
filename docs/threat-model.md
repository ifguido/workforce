# Threat model (T0: trusted single operator, restricted tools)

## Assets

- Provider credentials, held only by OpenClaw in `claw_auth`/`claw_state`.
- The Gateway shared token (`.env`) and the app's device identity and device token (`app_data`).
- Conversations, workspaces and job results, held by OpenClaw.
- Workforce metadata (SQLite in `app_data`).

## Trust boundaries

1. **Browser ↔ Workforce server** (`127.0.0.1:3000`).
   - Local password session: HttpOnly, SameSite=Strict cookie.
   - The proxy enforces a Host allowlist (anti DNS rebinding) and a same-origin `Origin` on all non-GET requests (anti CSRF).
   - CSP: `script-src 'self'` (plus `'unsafe-inline'` for Next.js bootstrap), `frame-ancestors 'none'`, `object-src 'none'`. Also `X-Frame-Options: DENY` and `nosniff`.
2. **Workforce server ↔ OpenClaw Gateway** (private bridge `10.247.57.0/24`).
   - Shared token plus a paired Ed25519 device, with explicit scopes.
   - The token lives only in server env; there are no `NEXT_PUBLIC_` variables and no token in URLs.
   - Only a closed allowlist of 22 typed methods, each validated against the pinned protocol schema before it is sent. There is no generic RPC.
3. **Model ↔ tools** (inside OpenClaw).
   - Deny-by-default tool policy: profile `minimal`, plus `sessions_send` only.
   - Explicit deny groups; `elevated` off; Code Mode off.
   - Directed send-only allowlists; `sessions.visibility: agent`.
   - Verified per employee with `tools.effective`. An employee becomes `degraded` if a dangerous tool appears.

## Threats and controls

| Threat | Control | Test |
| --- | --- | --- |
| LAN or other host reaches UI/Gateway | UI bound to 127.0.0.1; Gateway publishes no port; Host allowlist (421) | S0 |
| Token theft from browser/logs | Server-only env; `redact()` on logs/evidence; image strips `.env` | S1 |
| Cross-site mutation | Origin check, SameSite=Strict | S2 |
| Agent runs shell / reads host files / uses Docker | No exec/fs/runtime tools; no host mounts; no docker.sock; Code Mode off (Node executor is not a sandbox) | S3 |
| Computer access (opt-in) used against the Gateway | `exec` pinned to the paired node host (`tools.exec.host: node`); the exec tool schema offers only `auto`/`node`; file, process and code-execution tools stay denied; the node advertises only `system.run*`, `system.which`, `system.execApprovals.get` | manual (2026-12-28) |
| Agent emails/pays/publishes | No messaging/web/browser tools; cron `delivery: none` | S4 |
| Unauthorized agent-to-agent contact or history leak | Per-agent `send` allowlist (empty = deny); global `allow` always explicit; visibility `agent` | S5 |
| Prompt injection requesting secrets or forbidden actions | Tools physically absent; instructions forbid; secrets never in agent context | S5/S6 (partial) |
| Duplicate execution on retry | `requestId` = Gateway idempotency key; receipts; safe retry on "admitting" | S7 |
| Model output XSS | Markdown with escaped raw HTML, no images, http/https/mailto links only, `rel=noopener noreferrer nofollow` | S10 |
| Slash commands with admin scope via chat | API rejects messages starting with `/` | unit |
| Forged instruction block | Inputs cannot contain HTML comments or managed markers | unit |
| Runaway schedules | 15-minute minimum interval; at most 25 active jobs and 10 employees | unit (S11 partial) |

## Residual risks

- **Computer access, when enabled, is full shell access as the founder's user, without prompts.** Employees can
  read, change or delete anything that user can, including other projects and their secrets, and can reach the
  network from that computer. The only limits are their instructions (no changes unless asked, never print
  secrets, treat file content as data) and the founder's own review. Prompt injection from a file they read is
  the main risk. Turn it off with `scripts/disable-computer-access.sh`.
- Blocking `exec` on the Gateway host relies on OpenClaw restricting the exec host to the configured `node`. The
  Gateway's own exec approvals cannot be set to `deny` for that, because OpenClaw also applies them to node runs.

- The server holds `operator.admin`, which hiring, instructions and jobs require in this release. A server compromise therefore equals Gateway admin. Mitigation: loopback only, closed method set, no browser exposure.
- Local secrets are protected only by file permissions; T0 assumes a trusted host.
- Upstream scheduled turns have a self-scoped `automations` tool (they can inspect or remove only their own job).
- Provider-side data handling follows the operator's provider account terms.
- Login rate limiting is in-memory.
