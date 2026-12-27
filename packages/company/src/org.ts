import type { CompanyDoc, EmployeeSpec } from "./types";

export const LIMITS = { maxEmployees: 25, maxDepartments: 15, maxGoals: 10, maxListItems: 12 } as const;

export function slugKey(name: string, taken: string[]): string {
  const base = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "employee";
  let key = base;
  for (let i = 2; taken.includes(key); i++) key = `${base}-${i}`;
  return key;
}

/** Chain of managers from an employee up to the founder; null when the chain loops. */
export function managerChain(employees: EmployeeSpec[], key: string): string[] | null {
  const byKey = new Map(employees.map((e) => [e.key, e]));
  const chain: string[] = [];
  let cur = byKey.get(key)?.reportsTo ?? null;
  while (cur) {
    if (chain.includes(cur) || cur === key) return null;
    chain.push(cur);
    cur = byKey.get(cur)?.reportsTo ?? null;
  }
  return chain;
}

/** True when making `key` report to `managerKey` would create a reporting cycle. */
export function wouldCycle(employees: EmployeeSpec[], key: string, managerKey: string | null): boolean {
  if (!managerKey) return false;
  if (managerKey === key) return true;
  const next = employees.map((e) => (e.key === key ? { ...e, reportsTo: managerKey } : e));
  return managerChain(next, key) === null;
}

export function directReports(employees: EmployeeSpec[], key: string | null): EmployeeSpec[] {
  return employees.filter((e) => e.reportsTo === key);
}

/** The employee at the top of the org who coordinates work (Chief of Staff, else AI CEO, else first top-level). */
export function coordinatorOf(employees: EmployeeSpec[]): EmployeeSpec | undefined {
  return employees.find((e) => e.roleKey === "chief-of-staff")
    ?? employees.find((e) => e.roleKey === "ceo")
    ?? employees.find((e) => e.reportsTo === null);
}

/**
 * Default directed collaboration, derived from the org chart:
 * - everyone may ask their manager and their direct reports;
 * - the coordinator may ask everyone;
 * - department leads (people whose manager is the coordinator or the founder) may ask each other.
 */
export function defaultCollaborators(employees: EmployeeSpec[]): Map<string, string[]> {
  const coord = coordinatorOf(employees);
  const leads = employees.filter((e) => e.reportsTo === null || e.reportsTo === coord?.key).map((e) => e.key);
  const out = new Map<string, string[]>();
  for (const e of employees) {
    const set = new Set<string>();
    if (e.reportsTo) set.add(e.reportsTo);
    for (const r of directReports(employees, e.key)) set.add(r.key);
    if (coord && e.key === coord.key) for (const o of employees) set.add(o.key);
    if (leads.includes(e.key)) for (const l of leads) set.add(l);
    set.delete(e.key);
    out.set(e.key, employees.map((x) => x.key).filter((k) => set.has(k)));
  }
  return out;
}

export interface OrgNode { employee: EmployeeSpec; children: OrgNode[] }

/** Reporting tree under the founder. Employees whose chain is broken are returned as roots. */
export function orgTree(employees: EmployeeSpec[]): OrgNode[] {
  const keys = new Set(employees.map((e) => e.key));
  const build = (parent: string | null, seen: Set<string>): OrgNode[] =>
    employees
      .filter((e) => (parent === null ? e.reportsTo === null || !keys.has(e.reportsTo) || managerChain(employees, e.key) === null : e.reportsTo === parent))
      .filter((e) => !seen.has(e.key))
      .map((e) => {
        const next = new Set(seen).add(e.key);
        return { employee: e, children: build(e.key, next) };
      });
  return build(null, new Set());
}

export function departmentLead(doc: CompanyDoc, department: string): EmployeeSpec | undefined {
  const members = doc.employees.filter((e) => e.department === department);
  return members.find((m) => !members.some((o) => o.key === m.reportsTo)) ?? members[0];
}
