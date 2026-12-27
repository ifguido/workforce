import { describe, expect, it } from "vitest";
import { extractBlocks } from "@/server/work/protocol";
import { renderManagedBlock } from "@/server/services/instructions";
import { companyFromTemplate } from "@workforce/company";

const f = (o: unknown) => "```workforce\n" + JSON.stringify(o) + "\n```";

describe("work protocol", () => {
  it("extracts valid blocks and keeps the work as body", () => {
    const text = `# Plan\nDo X.\n\n${f({ type: "deliverable", task: "t1", status: "done", summary: "Wrote the plan" })}\n${f({ type: "proposal", kind: "feature_request", title: "Track signups", problem: "No signup events", needs: [{ from: "engineering", what: "add events" }] })}`;
    const r = extractBlocks(text);
    expect(r.errors).toEqual([]);
    expect(r.blocks.map((b) => b.type)).toEqual(["deliverable", "proposal"]);
    expect(r.body).toBe("# Plan\nDo X.");
  });

  it("reports invalid blocks instead of guessing", () => {
    const r = extractBlocks("```workforce\n{not json}\n```\n" + f({ type: "deliverable", task: "t1", status: "maybe", summary: "x" }));
    expect(r.blocks).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });

  it("validates plan shape and caps", () => {
    const tasks = Array.from({ length: 9 }, (_, i) => ({ assignee: "a", title: `T${i}`, detail: "d", dependsOn: [] }));
    expect(extractBlocks(f({ type: "plan", tasks })).blocks).toEqual([]);
    expect(extractBlocks(f({ type: "plan", tasks: tasks.slice(0, 3) })).blocks).toHaveLength(1);
  });

  it("coordinator instructions carry company context, KPIs and the plan protocol", () => {
    const doc = companyFromTemplate("saas", { name: "Acme" });
    const cos = doc.employees[0];
    const block = renderManagedBlock({ name: cos.name, title: cos.title, mission: cos.mission, company: doc.company, colleagues: [], kpis: [{ name: "Pipeline", target: "3x", source: { kind: "integration", integration: "crm" } }], coordinator: true, roster: [{ runtimeAgentId: "nora", name: "Nora", title: "CTO" }] });
    expect(block).toContain("**Acme**");
    expect(block).toContain("NO DATA YET: needs CRM");
    expect(block).toContain('"type":"plan"');
    expect(block).toContain("`nora`");
  });
});
