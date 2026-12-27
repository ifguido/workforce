# Release report: Workforce 0.2.0

Date: 2026-12-27. Runtime: OpenClaw 2026.12.21 (protocol 4).

- Website: https://workforce-ai-brown.vercel.app
- Source: https://github.com/ifguido/workforce
- Installers: [GitHub Releases](https://github.com/ifguido/workforce/releases)

Every result below was observed on this machine against a real OpenClaw Gateway and real model calls, unless it
says otherwise. Nothing in the app has a demo or mock mode.

## Definition of done

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Create a company | PASS | `tests/e2e/dod-clean-install.spec.ts` on a fresh app (new data dir and device): setup token, password, company profile. Passed in 44 s. |
| 2 | Pick the SaaS template | PASS | Same spec: the template puts 11 people in 7 departments. |
| 3 | Org chart with at least 5 employees | PASS | Same spec: at least 5 cards and no org issues. On apply, 11 OpenClaw agents were created, each with a distinct runtime id and status `ready`. |
| 4 | Real AI provider | PASS | Dev Gateway: subscription model `openai/gpt-6-astra`, `modelReady: true`. Desktop app: a key entered in the app goes through `models.authSetApiKey`. OpenClaw checked the invalid test key with OpenAI, which answered `providerOutcomes: auth-rejected`, and the app says so and blocks the next step. A valid paid key was **not** tested (none available). |
| 5 | Give the Chief of Staff a goal | PASS | Same spec: goal sent from the home composer. Alfred planned it: 1 plan, 5 tasks, `awaiting_approval`. |
| 6 | Tasks created and delegated | PASS | After approval, 5 tasks ran across Dana, Emma, Maya and Oliver, at most 2 at a time. |
| 7 | Real collaboration | PASS | 6 `sessions_send` delegations recorded in Activity on the clean instance (for example Oliver → Sofia). Earlier runs had Nora → Dana. |
| 8 | Verifiable deliverable | PASS | 7 deliverables, each with a runId and session key. Each one opens to the runtime transcript. |
| 9 | Decisions, activity and cost history | PASS | Timeline per goal; decisions (plan approved, triage, retry note); Activity (runs, delegations, changes). Tokens and cost per task, employee and department come from `chat.history` usage and `sessions.usage`. Goal: 53k tokens, $0.94 list-price estimate. |
| 10 | Restart without data loss | PASS | Dev instance restarted mid-work: goals, tasks and queue survived and the engine resumed. Desktop smoke run 2 relaunches on existing data and skips onboarding. T0 A7 restarted both containers. |
| 11 | Pause or cancel | PASS (cancel live) / unit (pause) | Cancel during a running task: the Gateway logged `chat run cancelled cause=rpc` for Maya's run, every open task became `cancelled`, decisions were recorded. Pause and resume are covered by the ledger and engine code, not by a live run. |
| 12 | Install by following the docs | PARTIAL | Desktop: the dmg was built, mounted, copied and launched; smoke test 31/31; clean-install e2e through the AI step. Docker image builds from the repo, and its contents are checked against an allow-list. `install.sh` was **not** run end to end: compose pins the project name `workforce`, so on this machine it would reuse the stack that is already running. It needs a clean machine or VM. |
| 13 | Landing and company-creation flow | PASS | The website is live. The builder runs in production (Playwright: template, edit, download, persisted after reload, no console errors). The downloaded file was imported by the app (11 people, 0 conflicts). |

### "Needs input" instead of a false "done"

Goals whose tasks could not be finished because data was missing used to end as `done`. They now end as
`needs_input`, and the founder can add information and run a task again.

- Live run: a task blocked for lack of customer feedback was given the founder's notes. It ran again and
  finished (`done`). The goal re-opened, was reviewed a second time, and ended `needs_input`, because two
  other tasks still lack data.
- 5 unit tests on a real SQLite ledger cover review, retry with information, re-run during a review, accept
  and cancel (`tests/unit/goal-lifecycle.test.ts`).

## What shipped

- **Company model (`packages/company`)**: 17 roles in 9 departments, 5 templates, validation (cycles,
  limits, duplicates), edit operations, export and import, and the shared org builder UI.
- **App**:
  - Onboarding in 5 steps.
  - Home composer (goal, announcement, message an employee).
  - Work inbox: plans, proposals with triage, blocked tasks.
  - Goal page: result, tasks, transcripts, timeline, numbers.
  - Org builder: drag to reparent, departments, who-can-ask-whom matrix, KPIs with a data source, budgets,
    jobs.
  - Dashboard: budgets, tokens by department, "what the company cannot see yet".
  - Chat, jobs, activity, and in-app provider setup.
- **Work engine**:
  - Plan → approve → dispatch → deliverables → review.
  - Proposals → triage → founder decision → goal → validation by the proposer.
  - Guardrails (D6 in EXECUTION_PLAN).
  - Budget pauses.
  - Instructions upgrade.
  - Stops OpenClaw's first-run "birth" ritual on new agents (`skipBootstrap` plus identity seeding).
- **Website (`site/`)**: static export. Landing, browser-only builder (nothing is uploaded), downloads.
- **Desktop (`desktop/`)**: Electron with bundled Node 24.24.0 (SHA-256 verified) and `openclaw@2026.12.21`
  on loopback. Separate state dir; never touches `~/.openclaw`.
- **`install.sh`**: Docker path for Linux and servers.

## Tests

| Suite | Result |
|---|---|
| `pnpm test` (unit) | 40/40 |
| `pnpm typecheck` (app and packages), `pnpm lint` | clean |
| `desktop: npm test` | 10/10 |
| Desktop packaged smoke (`desktop/scripts/smoke-mac.mjs`) on the final 0.2.0 dmg | 31/31 |
| GitHub Actions `desktop` workflow: macOS arm64 build and packaged smoke; Windows x64 build | pass (smoke 31/31 on the runner) |
| `dod-clean-install.spec.ts`, clean app on the dev Gateway | pass (44 s) |
| `dod-clean-install.spec.ts`, desktop dmg with an invalid key | pass: rejection shown, nothing proceeds |
| Website builder flow on production | pass |
| Layout: every app screen at 390 and 1440 px | no horizontal page overflow |

The T0 e2e specs (`a1`–`a8`, `s5`, `security`) target the original hire form and write into real chats.
They were not re-run against the new UI.

## Bugs found and fixed during verification

- **Repo copied into the server bundle.** A dynamic file path made Next trace the whole repo (local data,
  private docs) into the standalone server. The Docker image was spared by `.dockerignore`, but the desktop
  build would have shipped it. Fixed, and both builds now refuse anything outside an allow-list. A second
  case (the migrations lookup tracing old build output) was then caught by that guard.
- **Docker disk full.** Image builds filled the Docker VM disk (59 GB), and the Gateway's SQLite started
  failing with `disk I/O error`. Freed 8.7 GB of build cache, and the engine recovered without data loss.
- **Goal closed too early.** A goal could close while a re-run task was still queued during its review.
- **Wrong model state after saving a key.** The app read `tags: default` instead of `recommended`, ignored
  `providerOutcomes`, and did not wait for the catalog after a key was saved.
- **Dashboard totals.** They counted every agent on the Gateway, not only the company's employees.
- **Horizontal overflow** on mobile and in dashboard cards.

## Not done, or not verified

- **Windows**: the installer is built by CI and has never run on a Windows machine.
- **Code signing**: no Apple Developer ID or Authenticode signature. macOS needs "Open Anyway" on first
  launch.
- **Real API-key run**: no paid key was available. The key path was verified up to OpenAI rejecting an
  invalid key.
- **Subscriptions in the desktop app**: API keys only. Subscriptions work in the Docker install
  (`connect-provider.sh`).
- **Telegram and Slack**: not wired into the app. OpenClaw has the channels; configuring them needs bot
  tokens, which were not available.
- **One-click hosting**: not built. The Docker path works on a server.
- **Backups and restore**: export of the company file exists; a tested backup and restore of the full state
  does not.
- **License**: none chosen. The code is public but not licensed for redistribution; the owner decides.
- **Pause**: not run live. **Quota exhausted (S8)**: not run.

## Operational notes

- Test instances used the shared dev Gateway with separate app data and devices. The owner's own employees
  received no test messages.
- Test agents created during verification are listed in the session log and are deleted at the end.
