// Read-only evidence dump straight from the OpenClaw Gateway (not from Workforce's DB).
// Usage: OPENCLAW_GATEWAY_URL=ws://127.0.0.1:28789 pnpm tsx scripts/inspect-runtime.ts [agentId...]
import fs from "node:fs";
import { GatewayConnection } from "../src/server/runtime/gateway-connection";
import { redactDeep } from "../src/server/security/redact";

const url = process.env.OPENCLAW_GATEWAY_URL ?? "ws://127.0.0.1:28789";
const c = new GatewayConnection({ url, sharedToken: process.env.OPENCLAW_GATEWAY_TOKEN ?? "", dataDir: "data/smoke", label: "inspect", scopes: ["operator.read", "operator.admin"] });
c.start();
await c.waitReady(20_000);
const agents = await c.request<{ agents: Array<{ id: string; name?: string }> }>("agents.list", {});
const cfg = await c.request<{ config?: { tools?: Record<string, unknown>; agents?: { entries?: Record<string, { tools?: unknown }> } } }>("config.get", {});
const jobs = await c.request<{ jobs?: Array<Record<string, unknown>> }>("cron.list", { includeDisabled: true });
const runs = await c.request<{ entries?: Array<Record<string, unknown>> }>("cron.runs", { scope: "all", limit: 20 });
const ids = process.argv.slice(2).length ? process.argv.slice(2) : agents.agents.map((a) => a.id).filter((id) => id !== "main");
const perAgent: Record<string, unknown> = {};
for (const id of ids) {
  const f = await c.request<{ file?: { content?: string; hash?: string; path?: string } }>("agents.files.get", { agentId: id, name: "AGENTS.md" });
  const content = f.file?.content ?? "";
  const s = content.indexOf("<!-- workforce:managed:start -->");
  const e = content.indexOf("<!-- workforce:managed:end -->");
  perAgent[id] = {
    path: f.file?.path,
    managedBlock: s >= 0 && e > s ? content.slice(s, e + 30) : null,
    a2a: cfg.config?.agents?.entries?.[id]?.tools,
  };
}
const out = {
  at: new Date().toISOString(),
  gateway: c.hello?.serverVersion,
  agents: agents.agents.map((a) => ({ id: a.id, name: a.name })),
  tools: { profile: cfg.config?.tools?.profile, codeMode: cfg.config?.tools?.codeMode, agentToAgent: cfg.config?.tools?.agentToAgent, sessions: cfg.config?.tools?.sessions },
  jobs: (jobs.jobs ?? []).map((j) => ({ id: j.id, agentId: j.agentId, name: j.name, enabled: j.enabled, schedule: j.schedule, nextRunAtMs: (j.state as { nextRunAtMs?: number })?.nextRunAtMs })),
  recentRuns: (runs.entries ?? []).map((r) => ({ jobId: r.jobId, runId: r.runId, status: r.status, runAt: typeof r.runAtMs === "number" ? new Date(r.runAtMs).toISOString() : undefined, durationMs: r.durationMs, sessionKey: r.sessionKey, summary: String(r.summary ?? "").slice(0, 200) })),
  perAgent,
};
const safe = redactDeep(out);
fs.mkdirSync("evidence", { recursive: true });
const file = `evidence/runtime-${out.at.replace(/[:.]/g, "-")}.json`;
fs.writeFileSync(file, JSON.stringify(safe, null, 2));
console.log(JSON.stringify(safe, null, 2));
console.error(`written ${file}`);
await c.stop();
