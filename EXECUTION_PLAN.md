# Execution plan: "Build your company with AI employees"

Started 2026-12-27. Updated as work lands. This sits on top of the verified T0 (see `STATUS.md`).

## Product rule

The founder designs **who** (the org chart) and **what** (goals). The company works out **how**.
The founder is the CEO. The Chief of Staff (AI) collects what every area needs, proposes priorities and dispatches
approved work. Employees propose; the founder decides. No employee can change its own permissions, budget,
policy or the runtime.

## Architecture decisions (ADR summary)

| # | Decision | Why |
| --- | --- | --- |
| D1 | **pnpm workspace.**<br>`packages/company` holds the shared model: roles, templates, schema, validation and the org builder UI.<br>`site/` is the public static website.<br>`desktop/` is the Electron shell.<br>The root stays the app. | Lets the web builder and the app share the same model and the same builder. |
| D2 | **Public site is a static export**: no backend, no data collection. The builder runs in the browser and exports a `company.workforce.json`. The app imports it. | Small attack surface. Nothing for the vendor to hold. |
| D3 | **Work ledger in Workforce SQLite**: goals, tasks, proposals, decisions, deliverables, usage.<br>**Every turn runs in OpenClaw**: `chat.send` on per-task sessions, `agent.wait`, `chat.history`; employees still delegate natively with `sessions_send`.<br>Costs come from `sessions.usage` and per-message `usage.cost`. Runtime audit comes from `audit.list`. | The runtime stays the source of truth for execution. The ledger makes the work visible, budgetable and cancellable. |
| D4 | **Structured work protocol.**<br>Employees end a turn with fenced `workforce` JSON blocks: `plan`, `deliverable`, `proposal` or `triage`.<br>Blocks are validated with zod and linked to session and runId. Invalid or missing blocks are shown as-is and never guessed. | Agents have no tool to write to Workforce. A declared and validated protocol is auditable. |
| D5 | **Native OpenClaw session goals** (`sessions.goal.*`) are **not used** in this release. | They auto-continue, and only the model can set their budget. Deterministic dispatch keeps hard caps and cancel under founder control. |
| D6 | **Guardrails.**<br>Founder approval before work starts (configurable).<br>Caps: tasks per goal ≤ 12; depth ≤ 2; one running task per employee; 2 running company-wide.<br>Daily token budget per employee.<br>Dedupe by title. Reporting lines must form a DAG; delegation is directed. | Prevents loops, duplicate work and runaway spend. |
| D7 | **Desktop runs without Docker**, as the user chose.<br>Electron supervises a bundled official Node 24 that runs the npm `openclaw@2026.12.21` Gateway on loopback, with its own state dir (never `~/.openclaw`), plus the Workforce standalone server.<br>Docker Compose stays for servers. | One click locally. Isolation is lower than Docker; the tool policy stays deny-by-default. |
| D8 | **Visual design**: a Grok-like interaction model (centered composer, quiet sidebar, plain assistant text, user bubbles) under our own brand. Monochrome. | User choice. No third-party assets. |
| D9 | **Telegram and Slack** go through OpenClaw's native channels, configured by Workforce. They are optional. | Reuses the runtime. Not verifiable without bot tokens, so marked as prepared. |
| D10 | **Commits use the GitHub noreply email.** The public repo excludes `MASTER_PLAN.md`, `evidence/`, `data/` and `.env*`. | Privacy. |

## Work items

Status: `todo` / `doing` / `done` (verified) / `blocked`.

### P0: functional core

| ID | Item | Acceptance | Status |
| --- | --- | --- | --- |
| P0.1 | Company model: role catalog (15+ roles), templates (SaaS, startup, agency, digital business, blank), schema, validation | Unit tests: templates validate; cycles, duplicates and caps are rejected; export/import round-trips | done — 17 roles, 5 templates; `tests/unit/company.test.ts`, `ops.test.ts` |
| P0.2 | DB: company, departments, employee profile fields, goals, tasks, proposals, decisions, deliverables, usage | Migration applies to the existing DB without data loss | done — migration 0001 applied to existing DBs (dev, Docker, desktop) |
| P0.3 | Company service + API: profile, org draft, preview diff, apply (provision), export/import | Applying a 5+ employee SaaS org creates real agents with reporting and delegation lists in the runtime | done — SaaS org (11) applied live: agents, reporting, delegation lists |
| P0.4 | Managed instructions with company context, role, KPIs, manager/reports, collaborators, work protocol | Runtime `AGENTS.md` contains the block | done — managed `AGENTS.md` v3 with company, role, KPIs, colleagues, protocol |
| P0.5 | Work engine: goal, Chief of Staff plan, tasks, dispatch, deliverables, review; proposals, triage, founder decision, tasks, validation | Live: goal yields at least 2 tasks on 2 employees; deliverables stored with runId; restart-safe | done — live: plan → 5 tasks on 4 people → deliverables with runId → review; proposals loop closed |
| P0.6 | Pause/cancel: goal pause/resume, task cancel (`chat.abort`), job pause | Live abort recorded | done (cancel live with `chat.abort`; pause by code, not run live) |
| P0.7 | Org chart builder UI (shared): add/remove/reparent, departments, responsibilities, KPIs, tools, collaboration view | e2e: build 5+ org, apply | done — shared builder; e2e builds and applies an 11-person org |

### P1: product experience

| ID | Item | Acceptance | Status |
| --- | --- | --- | --- |
| P1.1 | Grok-like app shell + chat + home composer (talk to employee, department, Chief of Staff, whole company) | Screens, e2e | done — screens reviewed at 390/1440 px |
| P1.2 | Dashboard: working/blocked, tasks, goals, approvals, decisions, deliverables, costs per employee and department, KPIs with "no data — needs X" | No invented numbers; costs match `sessions.usage` | done — totals only for company employees; KPIs without a source say what is missing |
| P1.3 | Onboarding: company profile, then template or import, then org, then provider check, then apply | e2e from a clean app DB | done — `dod-clean-install.spec.ts` passes from a clean app DB |
| P1.4 | Public site: landing, builder, download/install, export file | Deployed to Vercel; builder exports a valid file; the app imports it | done — https://workforce-ai-brown.vercel.app; builder file imported by the app |
| P1.5 | In-app provider setup via `models.auth.setApiKey` | Settings shows the provider; the key is never returned | done — `models.authSetApiKey`; key never returned; key check outcome shown |

### P2: distribution and extensions

| ID | Item | Acceptance | Status |
| --- | --- | --- | --- |
| P2.1 | Desktop: Electron + native runtime, macOS arm64 dmg | dmg installs and launches; Gateway and app start; auto-pairing; UI loads | done — dmg 0.2.0, smoke 31/31, clean-install e2e to the AI step |
| P2.2 | CI: GitHub Actions builds mac/win installers on tag | Workflow file valid; Windows not tested locally | done — workflow on tags; Windows never run |
| P2.3 | CLI installer (`curl … \| bash`), Docker path | Runs on this machine into a temp dir | partial — `install.sh` written; not run here (would reuse the running compose project) |
| P2.4 | Channels: Telegram/Slack config UI through OpenClaw channels | Config validates; marked not verified end-to-end | todo — needs bot tokens; not wired |
| P2.5 | Backups: export company + SQLite snapshot | Restore test | partial — company file export/import only |

## Test strategy

- **Isolation.** The user's own company (Alfred/Oliver/Emma, Docker app on :3000) is never messaged by tests.
- **DoD flow.** Runs on a separate, clean Workforce instance (fresh DB, fresh device) against the same Gateway, so no provider credential is copied.
  - Delegation-list reconciliation merges instead of clobbering, so two instances can share a Gateway.
  - Test agents are deleted afterwards.
- **Desktop.** Tested with its own state dir and ports (Gateway 38789), without model calls.
- **Checks.** Typecheck, lint, unit tests and build run after every slice.

## Log

- 2026-12-27 03:20: initial commit of T0. Plan written. Verified primitives: `agent.wait`, `sessions.usage` (tokens and cost), `audit.list`, `chat.inject`, `models.auth.setApiKey`, `sessions.create {key}`.
- 2026-12-27 06:00: 0.2.0 released. Repo public, website live, dmg built and smoke-tested. See `RELEASE_REPORT.md`.
