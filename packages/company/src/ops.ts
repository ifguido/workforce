// Pure edits on a company file, shared by the public builder and the app's org editor.
// Each returns a new document; none of them can produce a reporting loop.
import type { CompanyDoc, Department, EmployeeSpec } from "./types";
import { DEPARTMENTS, roleByKey } from "./roles";
import { LIMITS, coordinatorOf, defaultCollaborators, slugKey, wouldCycle } from "./org";
import { employeeFromRole } from "./templates";

export function ensureDepartment(doc: CompanyDoc, key: string, name?: string): CompanyDoc {
  if (doc.departments.some((d) => d.key === key)) return doc;
  const known = DEPARTMENTS.find((d) => d.key === key);
  const dept: Department = known ? { ...known } : { key, name: name ?? key };
  return { ...doc, departments: [...doc.departments, dept] };
}

export function addDepartment(doc: CompanyDoc, name: string): { doc: CompanyDoc; key: string } {
  const key = slugKey(name, doc.departments.map((d) => d.key));
  if (doc.departments.length >= LIMITS.maxDepartments) throw new Error(`At most ${LIMITS.maxDepartments} departments`);
  return { doc: { ...doc, departments: [...doc.departments, { key, name: name.trim() }] }, key };
}

/** Removes a department nobody belongs to. */
export function removeDepartment(doc: CompanyDoc, key: string): CompanyDoc {
  if (doc.employees.some((e) => e.department === key)) throw new Error("Move or remove the people in this department first");
  return { ...doc, departments: doc.departments.filter((d) => d.key !== key) };
}

/**
 * Hires from the catalog (or a custom role) under a manager. The new hire gets sensible
 * colleagues: their manager, and the coordinator; both can ask them back.
 */
export function addEmployee(doc: CompanyDoc, roleKey: string, managerKey: string | null, opts: { department?: string; name?: string; title?: string } = {}): { doc: CompanyDoc; key: string } {
  if (doc.employees.length >= LIMITS.maxEmployees) throw new Error(`At most ${LIMITS.maxEmployees} employees`);
  const taken = doc.employees.map((e) => e.key);
  const takenNames = new Set(doc.employees.map((e) => e.name.toLowerCase()));
  let e: EmployeeSpec;
  if (roleKey === "custom") {
    const department = opts.department ?? doc.departments[0]?.key ?? "leadership";
    const name = uniqueName(opts.name ?? "New hire", takenNames);
    e = { key: slugKey(name, taken), name, roleKey: "custom", title: opts.title ?? "New role", department, reportsTo: managerKey, mission: "", responsibilities: [], kpis: [], collaborators: [], dailyTokenBudget: null, jobs: [] };
  } else {
    const role = roleByKey(roleKey);
    if (!role) throw new Error(`Unknown role ${roleKey}`);
    const name = uniqueName(opts.name ?? role.defaultName, takenNames);
    e = employeeFromRole(roleKey, taken, { name, key: slugKey(name, taken), reportsTo: managerKey, ...(opts.department ? { department: opts.department } : {}) });
  }
  let next = ensureDepartment(doc, e.department);
  const linked = new Set<string>();
  if (managerKey) linked.add(managerKey);
  const coord = coordinatorOf(next.employees);
  if (coord) linked.add(coord.key);
  e.collaborators = [...linked];
  next = {
    ...next,
    employees: [...next.employees.map((x) => (linked.has(x.key) && !x.collaborators.includes(e.key) ? { ...x, collaborators: [...x.collaborators, e.key] } : x)), e],
  };
  return { doc: next, key: e.key };
}

function uniqueName(base: string, taken: Set<string>): string {
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; i < 100; i++) if (!taken.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
  return `${base} ${Date.now() % 1000}`;
}

/** Removes someone; their reports move up to their manager and nobody keeps them as a colleague. */
export function removeEmployee(doc: CompanyDoc, key: string): CompanyDoc {
  const gone = doc.employees.find((e) => e.key === key);
  if (!gone) return doc;
  return {
    ...doc,
    employees: doc.employees
      .filter((e) => e.key !== key)
      .map((e) => ({ ...e, reportsTo: e.reportsTo === key ? gone.reportsTo : e.reportsTo, collaborators: e.collaborators.filter((c) => c !== key) })),
  };
}

/** Changes a manager. Returns the same document when the move would create a loop. */
export function reparent(doc: CompanyDoc, key: string, managerKey: string | null): CompanyDoc {
  if (key === managerKey || wouldCycle(doc.employees, key, managerKey)) return doc;
  return { ...doc, employees: doc.employees.map((e) => (e.key === key ? { ...e, reportsTo: managerKey } : e)) };
}

export function updateEmployee(doc: CompanyDoc, key: string, patch: Partial<Omit<EmployeeSpec, "key">>): CompanyDoc {
  let next: CompanyDoc = { ...doc, employees: doc.employees.map((e) => (e.key === key ? { ...e, ...patch } : e)) };
  if (patch.department) next = ensureDepartment(next, patch.department);
  if (patch.reportsTo !== undefined && wouldCycle(doc.employees, key, patch.reportsTo)) return doc;
  return next;
}

/** Sets whether `from` may ask `to` for help. Collaboration is directed. */
export function setCollaboration(doc: CompanyDoc, from: string, to: string, allowed: boolean): CompanyDoc {
  if (from === to) return doc;
  return {
    ...doc,
    employees: doc.employees.map((e) => {
      if (e.key !== from) return e;
      const has = e.collaborators.includes(to);
      if (allowed && !has) return { ...e, collaborators: [...e.collaborators, to] };
      if (!allowed && has) return { ...e, collaborators: e.collaborators.filter((c) => c !== to) };
      return e;
    }),
  };
}

/** Resets everyone's colleagues to the default: manager, reports, coordinator, department leads. */
export function resetCollaboration(doc: CompanyDoc): CompanyDoc {
  const collab = defaultCollaborators(doc.employees);
  return { ...doc, employees: doc.employees.map((e) => ({ ...e, collaborators: collab.get(e.key) ?? [] })) };
}

/** Keys of everyone who would create a loop if chosen as `key`'s manager (themselves and their reports). */
export function invalidManagers(doc: CompanyDoc, key: string): Set<string> {
  return new Set(doc.employees.filter((m) => m.key === key || wouldCycle(doc.employees, key, m.key)).map((m) => m.key));
}
