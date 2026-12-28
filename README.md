# Workforce

[Website](https://workforce-ai-brown.vercel.app) · [Design your company](https://workforce-ai-brown.vercel.app/build/) · [Download](https://github.com/ifguido/workforce/releases)

**Build your company with AI employees.** Design an org chart: a Chief of Staff, plus departments that work as
teams. They plan, delegate, ask each other for help and report back. You are the CEO and make the decisions.

Workforce runs on your own computer. [OpenClaw](https://github.com/openclaw/openclaw) is the runtime: every
employee is a persistent OpenClaw agent with its own workspace, memory and instructions. You bring your own AI
provider. Workforce adds the company on top of that: org chart, goals, plans, tasks, proposals, budgets and the
founder's inbox. It never makes up a result.

## What it does

- **Org chart builder.** Start from a template (SaaS, lean startup, agency, online business) or from scratch.
  Pick from 17 roles in 9 departments: Engineering, Product, Marketing, Communications, Sales, Data, Customer
  Success, Finance and Leadership. Move people by dragging, set who can ask whom, and give each person KPIs,
  a daily token budget and recurring jobs.
- **Goals go to the Chief of Staff.** They come back with a plan of 2 to 6 tasks for the right people. You
  approve the plan, the work runs (up to 2 tasks at a time), and colleagues ask each other through OpenClaw's
  `sessions_send`. A review summarises what was delivered, what is still unknown, and the next step.
- **A company that says what it needs.** While working, employees raise initiatives, feature requests, issues
  and advice for other teams. The Chief of Staff triages them and you decide. Approved proposals become goals.
  The proposer then checks the result.
- **Honest numbers.** Every KPI names its data source. If that source is not connected, the KPI shows "no data"
  and says what is missing. Tokens and cost per employee, task and department come from the runtime.
- **You stay in control.** Plans and proposals wait for your approval. Blocked work is shown as blocked, and
  you can add the missing information and run it again. Goals can be paused or cancelled. Employees never
  change their own permissions, budgets or reporting lines.
- **Secure by default.** Loopback only, local password, CSRF and Host checks. No shell, file, web or messaging
  tools, and no docker.sock. The Gateway token never reaches the browser.
- **Optional computer access.** `./scripts/enable-computer-access.sh` lets employees run commands on your
  computer (read a repo, search code, run git) through an OpenClaw node host, without prompts. The Gateway
  itself still cannot run commands. See [docs/installation.md](docs/installation.md#6-optional-computer-access).

## Install

| | |
|---|---|
| **Mac** (Apple Silicon, macOS 13+) | Download the `.dmg` from [Releases](https://github.com/ifguido/workforce/releases). It bundles Node and OpenClaw, so there is nothing else to install. The app is not notarized yet: see [desktop/README.md](desktop/README.md#signing-gatekeeper-smartscreen) for the first launch. |
| **Windows** (preview) | Download the `.exe` from Releases. CI builds it, but it has not been tested on a real Windows machine. |
| **Linux / server / Docker** | `curl -fsSL https://raw.githubusercontent.com/ifguido/workforce/main/install.sh \| bash` ([read it first](install.sh)) |

Then open the app and:

1. Choose a password.
2. Create your company from a template, or import a file you designed on the website.
3. Paste an API key from OpenAI, Anthropic, OpenRouter or Google.
4. Hire.

For subscription plans (ChatGPT/Codex, Claude), use the Docker install and `./scripts/connect-provider.sh`.
See [docs/installation.md](docs/installation.md).

## Repository

| Path | What |
|---|---|
| `src/` | The app: Next.js 16 server and UI, SQLite work ledger, OpenClaw adapter, work engine |
| `packages/company` | Company model: roles, templates, validation, edit operations and the shared org-builder UI |
| `site/` | Public website (static export): landing, browser-only company builder, downloads |
| `desktop/` | Electron app that supervises a native OpenClaw Gateway and the Workforce server |
| `ops/openclaw/` | Tool policy and delegation seed applied to the Gateway |
| `scripts/` | Bootstrap, provider connection, pairing, diagnostics |
| `docs/` | Installation, threat model, OpenClaw compatibility (every Gateway method used, with live shapes) |

## Development

Requires Node ≥ 22.19 (tested on 24.24.0) and pnpm 10.

```bash
pnpm install
pnpm dev            # http://127.0.0.1:3000; Gateway at OPENCLAW_GATEWAY_URL (dev: ws://127.0.0.1:28789)
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm --filter @workforce/site build     # public site into site/out
pnpm smoke:openclaw --phase=infra       # live Gateway contract check (creates and removes spike agents)
pnpm test:e2e                           # Playwright against the REAL stack
cd desktop && npm ci && npm test && npm run build:mac
```

Fixtures live only in `tests/fixtures`. Nothing in the app has a demo or mock mode.

Status and evidence are in `STATUS.md` and `RELEASE_REPORT.md`. The plan and decisions are in `EXECUTION_PLAN.md`.

## License

The Workforce code is proprietary and not yet licensed for redistribution. OpenClaw is MIT licensed; see
`THIRD_PARTY_NOTICES.md`.
