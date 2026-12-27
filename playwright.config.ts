import { defineConfig } from "@playwright/test";

// E2E runs against a REAL Workforce + OpenClaw Gateway (no mocks). Start the stack first.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: process.env.WF_BASE_URL ?? "http://127.0.0.1:3000",
    channel: process.env.WF_BROWSER_CHANNEL ?? "chrome",
    headless: true,
    actionTimeout: 60_000,
    screenshot: "only-on-failure",
    trace: "off",
  },
});
