import fs from "node:fs";
import { test, expect, type Page } from "@playwright/test";

// Definition of done, from a CLEAN install (fresh Workforce data dir, fresh Gateway state):
// setup → company profile → SaaS template → org chart (≥5) → AI provider → hire → first goal.
// Runs against a real app + Gateway, e.g. the packaged desktop app on its own ports:
//   WF_BASE_URL=http://127.0.0.1:3100 WF_SETUP_TOKEN_FILE=<userData>/app/setup-token \
//   WF_PASSWORD_FILE=<file with a 12+ char test password> [WF_TEST_PROVIDER_KEY_FILE=<file>] \
//   [WF_EXPECT_KEY_REJECTED=1  (an invalid key: checks the rejection and stops before hiring)] \
//   pnpm exec playwright test tests/e2e/dod-clean-install.spec.ts
// Never point it at an instance with real employees: it hires a full company.
const tokenFile = process.env.WF_SETUP_TOKEN_FILE;
const passwordFile = process.env.WF_PASSWORD_FILE;
const keyFile = process.env.WF_TEST_PROVIDER_KEY_FILE;
const read = (f?: string) => (f ? fs.readFileSync(f, "utf8").trim() : "");

test.skip(!tokenFile || !passwordFile, "needs WF_SETUP_TOKEN_FILE and WF_PASSWORD_FILE (clean instance only)");
test.setTimeout(15 * 60_000);

async function step(page: Page, name: string) {
  await page.screenshot({ path: `test-results/dod-${name}.png`, fullPage: true });
}

test("clean install to first goal", async ({ page }) => {
  const password = read(passwordFile);
  // 1. Setup: one-time token from the server's owner-only file, then a password.
  await page.goto("/login");
  await expect(page).toHaveURL(/\/setup/);
  const tokenField = page.getByLabel(/^Setup token/);
  if (await tokenField.isVisible()) await tokenField.fill(read(tokenFile));
  await page.getByLabel(/^New password/).fill(password);
  await page.getByRole("button", { name: "Create password" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 30_000 });

  // 2. Company profile.
  await page.getByLabel(/^Company name/).fill("Northwind Metrics");
  await page.getByLabel(/^Industry/).fill("B2B SaaS");
  await page.getByLabel(/^What the company does/).fill("Analytics for small online stores: one dashboard for sales, ads and stock.");
  await step(page, "1-company");
  await page.getByRole("button", { name: "Continue" }).click();

  // 3. Template.
  await page.getByRole("button", { name: /SaaS company/ }).click();
  await step(page, "2-template");
  await page.getByRole("button", { name: "Continue" }).click();

  // 4. Org chart: the template hires at least 5 people, with no org issues.
  await expect(page.getByRole("heading", { name: "Shape your org chart" })).toBeVisible();
  const cards = page.locator(".org-tree [draggable=true]");
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThanOrEqual(5);
  await step(page, "3-org");
  await page.getByRole("button", { name: "Continue" }).click();

  // 5. AI provider: a key saved through OpenClaw's models.authSetApiKey, then a default model.
  await expect(page.getByRole("heading", { name: "Connect your AI" })).toBeVisible();
  if (keyFile) {
    await page.getByRole("button", { name: "OpenAI", exact: true }).click();
    await page.getByLabel(/API key/).fill(read(keyFile));
    await page.getByRole("button", { name: "Save key" }).click();
    await expect(page.getByText(/Saved as OpenClaw profile/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByLabel(/API key/)).toHaveValue(""); // the key is not kept in the page
    if (process.env.WF_EXPECT_KEY_REJECTED) {
      // An invalid key: OpenClaw checks it with the provider and the app says so; nothing moves on.
      await expect(page.getByRole("status").filter({ hasText: /rejected this key/ })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("button", { name: "Use this model" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Review and create" })).toBeDisabled();
      await step(page, "4-ai-rejected");
      return;
    }
    await page.getByRole("button", { name: "Use this model" }).click();
  }
  const create = page.getByRole("button", { name: "Review and create" });
  await expect(create).toBeEnabled({ timeout: 60_000 });
  await step(page, "4-ai");
  await create.click();

  // 6. Hire: every person becomes an OpenClaw agent.
  const hire = page.getByRole("button", { name: /^Hire \d+ employees?$/ });
  await expect(hire).toBeVisible({ timeout: 30_000 });
  const hired = Number((await hire.innerText()).match(/\d+/)![0]);
  expect(hired).toBeGreaterThanOrEqual(5);
  await step(page, "5-review");
  await hire.click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/, { timeout: 10 * 60_000 });

  const emps = (await (await page.request.get("/api/employees")).json()) as { employees: Array<{ name: string; status: string; runtimeAgentId: string }> };
  expect(emps.employees.length).toBe(hired);
  expect(emps.employees.every((e) => e.status === "ready")).toBe(true);
  expect(new Set(emps.employees.map((e) => e.runtimeAgentId)).size).toBe(hired);
  await step(page, "6-home");

  // 7. First goal to the Chief of Staff from the home composer.
  const composer = page.getByRole("textbox").first();
  await composer.fill("Find out why trial users of our dashboard do not convert to paid");
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/work\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const goalId = page.url().split("/work/")[1].split(/[?#]/)[0];
  const g = (await (await page.request.get(`/api/goals/${goalId}`)).json()) as { goal: { status: string; coordinatorId: string }; tasks: Array<{ kind: string; status: string }> };
  expect(["planning", "awaiting_approval", "active"]).toContain(g.goal.status);
  expect(g.tasks.some((t) => t.kind === "plan")).toBe(true);
  await step(page, "7-goal");
});
