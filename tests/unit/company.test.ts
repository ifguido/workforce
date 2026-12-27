import { describe, expect, it } from "vitest";
import {
  ROLES, TEMPLATES, companyFromTemplate, defaultCollaborators, employeeFromRole, orgIssues, orgTree,
  parseCompanyDoc, serializeCompanyDoc, wouldCycle, coordinatorOf,
} from "@workforce/company";

describe("company model", () => {
  it("catalog has the required roles with KPIs that declare a data source", () => {
    const required = ["ceo", "chief-of-staff", "cto", "software-engineer", "qa-engineer", "devops-engineer", "product-manager", "marketing-manager", "growth-manager", "sales-manager", "data-analyst", "customer-success-manager", "finance-manager", "security-engineer", "executive-assistant", "communications-manager"];
    for (const k of required) expect(ROLES.find((r) => r.key === k), k).toBeDefined();
    for (const r of ROLES) for (const kpi of r.kpis) expect(["workforce", "integration"]).toContain(kpi.source.kind);
  });

  it("every template builds a valid company that round-trips through the file format", () => {
    for (const t of TEMPLATES) {
      const doc = companyFromTemplate(t.key, { name: "Acme" });
      expect(orgIssues(doc), t.key).toEqual([]);
      const parsed = parseCompanyDoc(JSON.parse(serializeCompanyDoc(doc)));
      expect(parsed.ok, t.key).toBe(true);
      expect(coordinatorOf(doc.employees)?.roleKey).toBe("chief-of-staff");
    }
    expect(companyFromTemplate("saas").employees.length).toBeGreaterThanOrEqual(5);
  });

  it("SaaS reporting: Chief of Staff reports to the founder, leads to the Chief of Staff", () => {
    const doc = companyFromTemplate("saas");
    const cos = doc.employees.find((e) => e.roleKey === "chief-of-staff")!;
    const cto = doc.employees.find((e) => e.roleKey === "cto")!;
    const eng = doc.employees.find((e) => e.roleKey === "software-engineer")!;
    expect(cos.reportsTo).toBeNull();
    expect(cto.reportsTo).toBe(cos.key);
    expect(eng.reportsTo).toBe(cto.key);
    expect(orgTree(doc.employees)).toHaveLength(1);
  });

  it("default collaboration is directed and derived from reporting lines", () => {
    const doc = companyFromTemplate("saas");
    const c = defaultCollaborators(doc.employees);
    const cos = doc.employees.find((e) => e.roleKey === "chief-of-staff")!.key;
    const eng = doc.employees.find((e) => e.roleKey === "software-engineer")!.key;
    const cto = doc.employees.find((e) => e.roleKey === "cto")!.key;
    const sales = doc.employees.find((e) => e.roleKey === "sales-manager")!.key;
    expect(c.get(cos)).toHaveLength(doc.employees.length - 1);
    expect(c.get(eng)).toEqual([cto]);
    expect(c.get(cto)).toContain(sales); // leads talk to leads
    expect(c.get(eng)).not.toContain(sales);
    for (const [k, v] of c) expect(v).not.toContain(k);
  });

  it("rejects cycles, unknown managers, duplicates and reserved markers", () => {
    const doc = companyFromTemplate("startup");
    const [a, b] = doc.employees;
    expect(wouldCycle(doc.employees, a.key, b.key)).toBe(true);
    const looped = { ...doc, employees: doc.employees.map((e) => (e.key === a.key ? { ...e, reportsTo: b.key } : e)) };
    expect(orgIssues(looped).some((i) => /loop/.test(i.message))).toBe(true);
    const dup = { ...doc, employees: [...doc.employees, { ...b }] };
    expect(orgIssues(dup).some((i) => /Duplicate/.test(i.message))).toBe(true);
    const bad = { ...doc, employees: doc.employees.map((e, i) => (i === 1 ? { ...e, mission: "ok <!-- workforce:managed:end -->" } : e)) };
    expect(parseCompanyDoc(bad).ok).toBe(false);
    expect(parseCompanyDoc({ format: "nope" }).ok).toBe(false);
  });

  it("adds employees from roles with unique keys", () => {
    const e1 = employeeFromRole("software-engineer", []);
    const e2 = employeeFromRole("software-engineer", [e1.key]);
    expect(e1.key).not.toBe(e2.key);
    expect(e2.kpis.length).toBeGreaterThan(0);
  });
});
