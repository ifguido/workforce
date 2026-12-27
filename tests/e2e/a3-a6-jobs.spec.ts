import { test, expect } from "@playwright/test";
import { employees, login, shot } from "./helpers";

type Job = { id: string; name: string; enabled: boolean; instructions: string; nextRunAt?: string; schedule: { kind: string; expression?: string; timezone?: string } };
type Run = { runtimeRunId: string; status: string; summary?: string };

test("A3/A4/A6: recurring job, run now, pause, edit job and mission", async ({ page }) => {
  await login(page);
  const oliver = (await employees(page)).find((e) => e.name === "Oliver")!;
  const jobName = `Weekday pipeline note ${Math.random().toString(36).slice(2, 6)}`;
  // Remove leftovers from earlier runs of this test (only jobs this test creates).
  const prev = ((await (await page.request.get(`/api/jobs?employeeId=${oliver.id}`)).json()) as { jobs: Job[] }).jobs.filter((j) => j.name.startsWith("Weekday pipeline note "));
  for (const j of prev) await page.request.delete(`/api/jobs/${j.id}`, { headers: { origin: new URL(page.url()).origin } });

  // A3 — create from the UI with a preset (no cron syntax shown to the user).
  await page.goto(`/employees/${oliver.id}`);
  await page.getByRole("tab", { name: "Jobs" }).click();
  await page.getByRole("button", { name: "New job" }).click();
  await page.getByLabel("Job name").fill(jobName);
  await page.getByLabel("What should they do each time?").fill("Write a two-line pipeline note: today's date, and the single most important next sales action. Say 'blocked' if you lack the data.");
  await page.getByRole("combobox", { name: /^Repeat/ }).selectOption("weekdays");
  await page.getByLabel("Time", { exact: true }).fill("09:00");
  await page.getByLabel("Timezone", { exact: true }).fill("Europe/Madrid");
  await expect(page.getByText("Preview: Weekdays at 09:00 (Europe/Madrid)")).toBeVisible();
  await page.getByRole("button", { name: "Create job" }).click();
  const row = page.locator("li", { hasText: jobName });
  await expect(row).toBeVisible();
  await expect(row).toContainText("enabled");

  const listed = async () => ((await (await page.request.get(`/api/jobs?employeeId=${oliver.id}`)).json()) as { jobs: Job[] }).jobs.find((j) => j.name === jobName);
  const job = (await listed())!;
  expect(job.schedule).toMatchObject({ kind: "cron", expression: "0 9 * * 1-5", timezone: "Europe/Madrid" });
  expect(job.enabled).toBe(true);
  expect(job.nextRunAt).toBeTruthy();
  await shot(page, "a3-job-created");

  // A4 — Run now: enqueue returns an id; success only once run history has a terminal entry.
  const runResp = page.waitForResponse((r) => r.url().endsWith(`/api/jobs/${job.id}/run`) && r.request().method() === "POST");
  await row.getByRole("button", { name: "Run now" }).click();
  const { runId } = (await (await runResp).json()) as { runId: string };
  expect((await runResp).status()).toBe(202);
  await expect(row.getByText("queued", { exact: true })).toBeVisible();
  await expect.poll(async () => {
    const runs = ((await (await page.request.get(`/api/runs?jobId=${job.id}`)).json()) as { runs: Run[] }).runs;
    return runs.find((r) => r.runtimeRunId === runId)?.status ?? "pending";
  }, { timeout: 180_000, intervals: [2000] }).toMatch(/completed|failed|skipped/);
  await expect(row.getByText(/runtime: (completed|failed)/).first()).toBeVisible({ timeout: 30_000 });
  await shot(page, "a4-run-now");

  // A6 — pause, confirmed by the scheduler (cron.list via API).
  await row.getByRole("button", { name: "Pause" }).click();
  await expect.poll(async () => (await listed())?.enabled, { timeout: 30_000 }).toBe(false);
  await expect(row).toContainText("paused");
  // Edit the job's instructions.
  await row.getByRole("button", { name: "Edit" }).click();
  const newInstr = "Write a one-line pipeline note with today's date and the top next action.";
  await row.getByLabel("What should they do each time?").fill(newInstr);
  await row.getByRole("button", { name: "Save job" }).click();
  await expect.poll(async () => (await listed())?.instructions, { timeout: 30_000 }).toBe(newInstr);
  // No duplicates created by edits.
  const all = ((await (await page.request.get(`/api/jobs?employeeId=${oliver.id}`)).json()) as { jobs: Job[] }).jobs.filter((j) => j.name === jobName);
  expect(all).toHaveLength(1);
  await shot(page, "a6-job-paused-edited");

  // A6 — edit the employee's mission; instructions are rewritten in the runtime (AGENTS.md).
  await page.getByRole("tab", { name: "Profile" }).click();
  const mission = `Identify and qualify small online stores (focus: independent fashion shops). Keep a deduplicated lead list with sources and report pipeline status concisely. Rev ${Date.now()}.`;
  await page.getByLabel("Responsibilities").fill(mission);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => ((await (await page.request.get(`/api/employees/${oliver.id}`)).json()) as { employee: { mission: string } }).employee.mission, { timeout: 30_000 }).toBe(mission);
  const count = (await employees(page)).filter((e) => e.name === "Oliver").length;
  expect(count).toBe(1);
  test.info().annotations.push({ type: "jobId", description: job.id }, { type: "runId", description: runId }, { type: "missionRev", description: mission.slice(-20) });
});
