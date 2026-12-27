import { describe, expect, it } from "vitest";
import { addDepartment, addEmployee, companyFromTemplate, invalidManagers, orgIssues, removeDepartment, removeEmployee, reparent, resetCollaboration, setCollaboration, updateEmployee } from "@workforce/company";

const base = () => companyFromTemplate("saas", { name: "Acme" });

describe("org editing operations", () => {
  it("hires from the catalog under a manager and links them both ways with manager and coordinator", () => {
    const doc = base();
    const nora = doc.employees.find((e) => e.roleKey === "cto")!;
    const { doc: next, key } = addEmployee(doc, "software-engineer", nora.key);
    const hire = next.employees.find((e) => e.key === key)!;
    expect(hire.name).toBe("Theo 2");
    expect(hire.reportsTo).toBe(nora.key);
    expect(hire.collaborators).toEqual(expect.arrayContaining([nora.key, "alfred"]));
    expect(next.employees.find((e) => e.key === nora.key)!.collaborators).toContain(key);
    expect(orgIssues(next)).toEqual([]);
  });

  it("adds the department of a hire when the company did not have it", () => {
    const doc = companyFromTemplate("blank", { name: "Solo" });
    const { doc: next } = addEmployee(doc, "finance-manager", "alfred");
    expect(next.departments.map((d) => d.key)).toContain("finance");
    expect(orgIssues(next)).toEqual([]);
  });

  it("never creates a reporting loop", () => {
    const doc = base();
    const nora = doc.employees.find((e) => e.roleKey === "cto")!;
    const theo = doc.employees.find((e) => e.roleKey === "software-engineer")!;
    expect(reparent(doc, nora.key, theo.key)).toBe(doc);
    expect(updateEmployee(doc, nora.key, { reportsTo: theo.key })).toBe(doc);
    expect(invalidManagers(doc, nora.key).has(theo.key)).toBe(true);
    expect(invalidManagers(doc, theo.key).has(nora.key)).toBe(false);
    const moved = reparent(doc, theo.key, null);
    expect(moved.employees.find((e) => e.key === theo.key)!.reportsTo).toBeNull();
  });

  it("removing someone moves their reports up and drops them from every colleague list", () => {
    const doc = base();
    const nora = doc.employees.find((e) => e.roleKey === "cto")!;
    const next = removeEmployee(doc, nora.key);
    expect(next.employees.some((e) => e.key === nora.key)).toBe(false);
    for (const e of next.employees) expect(e.collaborators).not.toContain(nora.key);
    expect(next.employees.find((e) => e.roleKey === "software-engineer")!.reportsTo).toBe(nora.reportsTo);
    expect(orgIssues(next)).toEqual([]);
  });

  it("collaboration is directed and resettable", () => {
    const doc = base();
    const theo = doc.employees.find((e) => e.roleKey === "software-engineer")!;
    const oliver = doc.employees.find((e) => e.roleKey === "sales-manager")!;
    const next = setCollaboration(doc, theo.key, oliver.key, true);
    expect(next.employees.find((e) => e.key === theo.key)!.collaborators).toContain(oliver.key);
    expect(next.employees.find((e) => e.key === oliver.key)!.collaborators).not.toContain(theo.key);
    expect(resetCollaboration(next)).toEqual(doc);
  });

  it("departments can be added, and removed only when empty", () => {
    const { doc, key } = addDepartment(base(), "Partnerships");
    expect(key).toBe("partnerships");
    expect(() => removeDepartment(doc, "engineering")).toThrow();
    expect(removeDepartment(doc, key).departments.some((d) => d.key === key)).toBe(false);
  });

  it("custom roles start blank and are valid", () => {
    const { doc, key } = addEmployee(base(), "custom", "alfred", { department: "sales" });
    const e = doc.employees.find((x) => x.key === key)!;
    expect(e.roleKey).toBe("custom");
    expect(e.department).toBe("sales");
    expect(orgIssues(doc)).toEqual([]);
  });
});
