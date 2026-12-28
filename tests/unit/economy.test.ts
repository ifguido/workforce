// Spending less: the short team, batched triage, the company budget and briefs read once.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { companyFromTemplate, companyProfileSchema, emptyProfile } from "@workforce/company";
import { renderManagedBlock } from "@/server/services/instructions";
import { planBlock } from "@/server/work/protocol";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-economy-"));
process.env.WORKFORCE_DATA_DIR = dir;

describe("short team", () => {
  it("is a Chief of Staff and one owner each for engineering, communications, marketing and support", () => {
    const doc = companyFromTemplate("short");
    expect(doc.employees.map((e) => e.roleKey)).toEqual(["chief-of-staff", "cto", "communications-manager", "marketing-manager", "support-lead"]);
    const cos = doc.employees[0];
    expect(doc.employees.slice(1).every((e) => e.reportsTo === cos.key)).toBe(true);
    expect(doc.departments.map((d) => d.key)).toEqual(["leadership", "engineering", "marketing", "communications", "support"]);
  });
});

describe("company budget", () => {
  it("defaults for profiles saved before it existed", () => {
    const { companyDailyTokenBudget: _drop, ...old } = emptyProfile();
    void _drop;
    const p = companyProfileSchema.parse(old);
    expect(p.companyDailyTokenBudget).toBe(600_000);
  });
  it("adds every agent's usage and compares it with the budget", async () => {
    const { companyUsage } = await import("@/server/work/engine");
    const u = companyUsage(new Map([["a", { tokens: 400_000 }], ["b", { tokens: 250_000 }]]));
    expect(u).toEqual({ used: 650_000, budget: 600_000, over: true });
  });
});

describe("batched triage", () => {
  it("reads the proposals a triage task covers", async () => {
    const { triageIdsOf } = await import("@/server/work/engine");
    const a = "0f2294c8-14ef-4878-a573-c7091d2d302d";
    const b = "11111111-2222-3333-4444-555555555555";
    expect(triageIdsOf({ detail: `- One (proposal ${a})\n- Two (proposal ${b})`, proposalId: a })).toEqual([a, b]);
    expect(triageIdsOf({ detail: "Old single triage title", proposalId: a })).toEqual([a]);
  });
});

describe("briefs read once", () => {
  it("plans may mark the task that reads shared material for everyone", () => {
    const p = planBlock.parse({ type: "plan", tasks: [{ assignee: "nora", title: "Leer el repo", detail: "Brief para todos", brief: true }, { assignee: "sofia", title: "Plan", detail: "x", dependsOn: [0] }] });
    expect(p.tasks[0].brief).toBe(true);
    expect(p.tasks[1].brief).toBeUndefined();
  });
  it("keeps the latest three, one per title, and shortens long ones", async () => {
    const { addKnowledge, companyKnowledge } = await import("@/server/services/knowledge");
    const at = new Date().toISOString();
    for (const i of [1, 2, 3, 4]) addKnowledge({ taskId: `t${i}`, title: `Brief ${i}`, by: "Nora (CTO)", at, content: `c${i}` });
    addKnowledge({ taskId: "t5", title: "brief 4", by: "Nora (CTO)", at, content: "x".repeat(6000) });
    const k = companyKnowledge();
    expect(k.map((x) => x.taskId)).toEqual(["t5", "t3", "t2"]);
    expect(k[0].content).toMatch(/shortened/);
  });
  it("go into every employee's instructions, with the rules that keep usage down", () => {
    const base = { name: "Sofia", title: "Marketing Manager", mission: "m", colleagues: [{ runtimeAgentId: "nora", name: "Nora", title: "CTO" }] };
    const text = renderManagedBlock({ ...base, knowledge: [{ title: "Weball en una página", by: "Nora (CTO)", at: "2026-12-28T10:00:00Z", content: "Weball gestiona ligas." }] });
    expect(text).toContain("## What the team already knows");
    expect(text).toContain("### Weball en una página (by Nora (CTO), 2026-12-28)");
    expect(text).toMatch(/costs the company AI usage/);
    const coord = renderManagedBlock({ ...base, coordinator: true, roster: [] });
    expect(coord).toMatch(/Never have two people read the same thing/);
    expect(coord).toContain('"brief":false');
  });
});
