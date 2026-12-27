import { test, expect } from "@playwright/test";
import { login, shot } from "./helpers";

// A1: create Alfred, Oliver and Emma from the UI; each gets a distinct native agent id.
const TEAM = [
  { name: "Oliver", title: "Sales Manager", mission: "Identify and qualify small online stores that could use our analytics product. Keep a deduplicated lead list with sources and report pipeline status concisely.", colleagues: [] as string[] },
  { name: "Emma", title: "Engineering Lead", mission: "Own technical questions about our product: architecture, integrations, effort estimates and risks. Give clear, honest estimates and say when something is unknown.", colleagues: [] as string[] },
  { name: "Alfred", title: "Chief of Staff", mission: "Coordinate the team. Turn the operator's requests into concrete next steps. Ask Oliver for sales input and Emma for engineering input when their expertise is needed, then report back with a short summary that credits who said what.", colleagues: ["Oliver", "Emma"] },
];

test("hire the founding team from the UI", async ({ page }) => {
  await login(page);
  for (const m of TEAM) {
    // Idempotent: skip anyone already hired (checked against the API, not a half-loaded page).
    const existing = (await (await page.request.get("/api/employees")).json()) as { employees: Array<{ name: string }> };
    if (existing.employees.some((e) => e.name === m.name)) continue;
    await page.goto("/employees");
    await page.getByRole("link", { name: "Hire employee" }).first().click();
    await page.getByLabel("Name").fill(m.name);
    await page.getByLabel("Job title").fill(m.title);
    await page.getByLabel("Responsibilities").fill(m.mission);
    for (const c of m.colleagues) await page.getByRole("checkbox", { name: new RegExp(`^${c}`) }).check();
    await page.getByRole("button", { name: "Hire employee" }).click();
    await expect(page.getByRole("heading", { name: m.name })).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText("ready", { exact: true }).first()).toBeVisible({ timeout: 120_000 });
  }
  // Survives a full reload (list comes from persisted metadata + runtime ids).
  await page.goto("/employees");
  await page.reload();
  for (const m of TEAM) await expect(page.locator("tbody tr", { hasText: m.title })).toContainText("ready");
  const ids = await page.locator("tbody tr td:nth-child(4)").allInnerTexts();
  expect(new Set(ids).size).toBe(TEAM.length);
  await shot(page, "a1-employees");
});
