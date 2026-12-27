import { test, expect } from "@playwright/test";
import { chatTurn, employees, login, shot } from "./helpers";

// A2: real model replies from each employee, with runtime run ids and persisted history.
test("chat with each employee", async ({ page }) => {
  await login(page);
  for (const name of ["Alfred", "Oliver", "Emma"]) {
    const emp = (await employees(page)).find((e) => e.name === name)!;
    const reply = await chatTurn(page, emp, "In one sentence: what is your name and your job title?");
    await expect(reply).toContainText(name);
    await expect(reply.locator("header .font-mono")).toHaveText(/^[0-9a-f]{8}$/); // runtime runId prefix
    const hist = (await (await page.request.get(`/api/chat/${emp.id}`)).json()) as { messages: Array<{ role: string; text: string }> };
    expect(hist.messages.some((m) => m.role === "assistant" && m.text.includes(name))).toBe(true);
    await shot(page, `a2-chat-${name.toLowerCase()}`);
  }
});
