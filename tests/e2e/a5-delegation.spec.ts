import { test, expect } from "@playwright/test";
import { chatTurn, employees, login, shot } from "./helpers";

// A5: Alfred autonomously invokes sessions_send; Oliver runs his own turn; evidence is the
// runtime tool result + Oliver's inbound inter-session message, not model prose.
test("Alfred delegates to Oliver", async ({ page }) => {
  await login(page);
  const team = await employees(page);
  const alfred = team.find((e) => e.name === "Alfred")!;
  const oliver = team.find((e) => e.name === "Oliver")!;
  // Unique per run so the answer cannot come from Alfred's own session memory.
  const nonce = Math.random().toString(36).slice(2, 8);
  const reply = await chatTurn(page, alfred, `New request ${nonce}: ask Oliver right now for one realistic sales goal for the first month, in one sentence, mentioning the code ${nonce}. Do not answer from memory. Then tell me his answer, credited to him.`);
  const tool = reply.locator("details", { hasText: "Asked Oliver" });
  await expect(tool).toHaveCount(1);
  await expect(tool.locator("summary")).toContainText("ok");
  await tool.locator("summary").click();
  await shot(page, "a5-alfred-delegation");

  const olivers = (await (await page.request.get(`/api/chat/${oliver.id}`)).json()) as { messages: Array<{ role: string; fromAgent?: string; text: string }> };
  const inbound = olivers.messages.filter((m) => m.role === "other" && m.fromAgent === alfred.runtimeAgentId && m.text.includes(nonce));
  expect(inbound.length).toBeGreaterThan(0);

  await page.goto("/activity");
  await expect(page.locator("li", { hasText: "delegation" }).filter({ hasText: "Alfred → Oliver" }).first()).toBeVisible({ timeout: 60_000 });
  await shot(page, "a5-activity");
});
