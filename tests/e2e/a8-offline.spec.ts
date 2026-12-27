import { test, expect } from "@playwright/test";
import { employees, login, shot } from "./helpers";

// A8: run ONLY while the Gateway is stopped (WF_EXPECT_OFFLINE=1). UI degrades with the real
// error; nothing is invented; mutations are refused with 503.
test.skip(!process.env.WF_EXPECT_OFFLINE, "requires the Gateway to be stopped");

test("degrades honestly while the Gateway is offline", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("status")).toContainText("OpenClaw Gateway is offline", { timeout: 30_000 });
  const emma = (await employees(page)).find((e) => e.name === "Emma")!; // local metadata still readable
  const origin = new URL(page.url()).origin;
  const send = await page.request.post(`/api/chat/${emma.id}`, { headers: { origin }, data: { text: "hello", requestId: crypto.randomUUID() } });
  expect(send.status()).toBe(503);
  expect(((await send.json()) as { error: { code: string; retryable: boolean } }).error).toMatchObject({ retryable: true });
  const jobs = await page.request.get("/api/jobs");
  expect(jobs.status()).toBe(503); // no cached/fake job list
  await page.goto("/jobs");
  await expect(page.getByText("RUNTIME_UNAVAILABLE").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("No jobs.")).toHaveCount(0); // never an invented empty state
  await shot(page, "a8-offline-jobs");
  await page.goto(`/employees/${emma.id}`);
  await expect(page.getByText("RUNTIME_UNAVAILABLE").first()).toBeVisible({ timeout: 15_000 });
  await shot(page, "a8-offline-chat");
});
