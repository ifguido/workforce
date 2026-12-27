import fs from "node:fs";
import { expect, type Page } from "@playwright/test";

export function password() {
  const p = process.env.WF_E2E_PASSWORD ?? (fs.existsSync("data/app/dev-admin-password") ? fs.readFileSync("data/app/dev-admin-password", "utf8").trim() : "");
  if (!p) throw new Error("Set WF_E2E_PASSWORD");
  return p;
}

export async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(password());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

export async function shot(page: Page, name: string) {
  fs.mkdirSync("evidence/screens", { recursive: true });
  await page.screenshot({ path: `evidence/screens/${name}.png`, fullPage: true });
}

export type Emp = { id: string; name: string; runtimeAgentId: string };
export async function employees(page: Page): Promise<Emp[]> {
  const r = await page.request.get("/api/employees");
  return ((await r.json()) as { employees: Emp[] }).employees;
}

/** Send through the UI and wait for the runtime to finish the turn (history no longer active). */
export async function chatTurn(page: Page, emp: Emp, text: string) {
  await page.goto(`/employees/${emp.id}`);
  await expect(page.getByRole("tab", { name: "Chat" })).toHaveAttribute("aria-selected", "true");
  const replies = page.locator("article", { has: page.locator("header > span.font-semibold", { hasText: new RegExp(`^${emp.name}$`) }) });
  await page.waitForLoadState("networkidle");
  const before = await replies.count();
  await page.getByLabel(`Message ${emp.name}`).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(replies).toHaveCount(before + 1, { timeout: 180_000 });
  await expect.poll(async () => {
    const r = await page.request.get(`/api/chat/${emp.id}`);
    return ((await r.json()) as { active: boolean }).active;
  }, { timeout: 180_000, intervals: [2000] }).toBe(false);
  await page.waitForTimeout(2500); // let the 1.5s poller render the final state
  return replies.last();
}
